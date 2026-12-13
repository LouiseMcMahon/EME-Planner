/* Low-resolution panorama builder: paints camera frames into an equirectangular (azimuth x elevation) image using the
 * same sensor geometry as the skyline scan. The picture only gives context to the obstruction chart, so it is kept small
 * on purpose: 4 pixels per degree (1440 px wide for the full circle), from elMin to elMax degrees of elevation.
 * That is a few hundred kilobytes at most as a JPEG, and the frames it is built from are already downscaled by the scanner.
 *
 * For each frame, every panorama pixel inside the frame's footprint is projected back into the camera image
 * (the inverse of Orient.pixelRay). Where frames overlap the pixel nearest a frame's centre wins, which avoids the
 * worst of the lens edge. No blending or exposure matching: it is a reference picture, not a photo.
 */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  // Stryker disable next-line ArithmeticOperator: the result is only used to place a window whose columns are wrapped modulo 360 by the caller
  const norm360 = x => ((x % 360) + 360) % 360;

  // The part of the panorama a camera frame can touch: rows j0..j1 and columns i0..i1 (columns may run past either edge; the caller wraps them).
  function frameWindow(p, fr) {
    const { ppd, elMin, elMax } = p, f = fr.basis.f, halfDiag = Math.atan(Math.hypot(fr.W, fr.H) / 2 / fr.fpx) * R2D;   // angular radius of the frame
    const fAz = norm360(Math.atan2(f[0], f[1]) * R2D + fr.offset), fEl = Math.asin(Math.max(-1, Math.min(1, f[2]))) * R2D;
    const e0 = Math.max(elMin, fEl - halfDiag), e1 = Math.min(elMax, fEl + halfDiag);
    // Stryker disable next-line EqualityOperator: the band and the frame touching in a single elevation is not a case that can be set up
    if (e1 <= e0) return null;
    // azimuth span: wider near the zenith; if the frame reaches a pole take everything
    const cosMin = Math.cos(Math.max(Math.abs(e0), Math.abs(e1)) * D2R);
    // Stryker disable next-line EqualityOperator: the pole limit is never met exactly
    const span = (Math.abs(fEl) + halfDiag >= 89) ? 180 : Math.min(180, halfDiag / cosMin + 1);
    return { j0: Math.floor((elMax - e1) * ppd), j1: Math.min(p.H - 1, Math.ceil((elMax - e0) * ppd)),
      i0: Math.round((fAz - span) * ppd), i1: Math.round((fAz + span) * ppd) };
  }
  // Where panorama column i of a row lands in the camera frame: pixel (px, py) and distance d from the frame centre in focal lengths, or null.
  function cellInFrame(p, fr, i, row) {
    const { f, r, u } = fr.basis, az = (i + 0.5) / p.ppd - fr.offset;                // back to the sensor's frame
    const vx = Math.sin(az * D2R) * row.ce, vy = Math.cos(az * D2R) * row.ce, vz = row.se, a = vx * f[0] + vy * f[1] + vz * f[2];
    if (a < 0.2) return null;
    const X = (vx * r[0] + vy * r[1] + vz * r[2]) / a, Y = (vx * u[0] + vy * u[1] + vz * u[2]) / a, px = fr.W / 2 + X * fr.fpx, py = fr.H / 2 - Y * fr.fpx;
    if (px < 0 || py < 0 || px >= fr.W - 1 || py >= fr.H - 1) return null;
    return { px, py, d: Math.hypot(X, Y) };
  }
  // Bilinear sample of the frame at the hit position into the panorama pixel starting at q.
  function sampleInto(rgba, q, fr, hit) {
    const { data, W } = fr, x0 = hit.px | 0, y0 = hit.py | 0, fx = hit.px - x0, fy = hit.py - y0, o = (y0 * W + x0) * 4, o2 = o + W * 4;
    // Stryker disable next-line EqualityOperator: a fourth value written to the alpha slot is overwritten with 255 on the next line
    for (let c = 0; c < 3; c++) rgba[q + c] = (data[o + c] * (1 - fx) + data[o + 4 + c] * fx) * (1 - fy) + (data[o2 + c] * (1 - fx) + data[o2 + 4 + c] * fx) * fy;
    rgba[q + 3] = 255;
  }
  class Pano {
    constructor(ppd = 4, elMin = -10, elMax = 70) {
      this.ppd = ppd; this.elMin = elMin; this.elMax = elMax;
      this.W = Math.round(360 * ppd); this.H = Math.round((elMax - elMin) * ppd);
      this.rgba = new Uint8ClampedArray(this.W * this.H * 4);
      this.best = new Float32Array(this.W * this.H).fill(Infinity);   // distance from frame centre (in focal lengths) of the pixel kept
      this.frames = 0;
    }
    // data: RGBA of the camera frame (W x H); fpx: focal length in pixels; basis: Orient.cameraBasis; offset: degrees added to azimuth
    addFrame({ data, W, H, fpx, basis, offset = 0 }) {
      const fr = { data, W, H, fpx, basis, offset }, win = frameWindow(this, fr);
      if (!win) return 0;
      let wrote = 0;
      for (let j = win.j0; j <= win.j1; j++) {
        const el = this.elMax - (j + 0.5) / this.ppd, row = { j, ce: Math.cos(el * D2R), se: Math.sin(el * D2R) };
        for (let ii = win.i0; ii <= win.i1; ii++) {
          const i = ((ii % this.W) + this.W) % this.W, hit = cellInFrame(this, fr, i, row);
          if (!hit) continue;
          const k = j * this.W + i;
          if (hit.d >= this.best[k]) continue;
          sampleInto(this.rgba, k * 4, fr, hit); this.best[k] = hit.d; wrote++;
        }
      }
      this.frames++;
      return wrote;
    }
    // fraction of the panorama pixels that have been painted, in the elevation band [e0, e1]
    coverage(e0 = 0, e1 = 40) {
      const j0 = Math.floor((this.elMax - e1) * this.ppd), j1 = Math.ceil((this.elMax - e0) * this.ppd);
      let n = 0, t = 0;
      for (let j = Math.max(0, j0); j < Math.min(this.H, j1); j++) for (let i = 0; i < this.W; i++) { t++; if (this.best[j * this.W + i] !== Infinity) n++; }
      return t ? n / t : 0;
    }
    reset() { this.rgba.fill(0); this.best.fill(Infinity); this.frames = 0; }
  }

  const api = { Pano, frameWindow, cellInFrame };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Pano = api;
})(globalThis);   // globalThis is window in a browser
