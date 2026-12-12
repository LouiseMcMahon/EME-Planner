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
  const norm360 = x => ((x % 360) + 360) % 360;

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
      const { ppd, elMin, elMax } = this, PW = this.W, PH = this.H, cx = W / 2, cy = H / 2;
      const halfDiag = Math.atan(Math.hypot(W, H) / 2 / fpx) * R2D;                 // angular radius of the frame
      const f = basis.f, r = basis.r, u = basis.u;
      const fAz = norm360(Math.atan2(f[0], f[1]) * R2D + offset), fEl = Math.asin(Math.max(-1, Math.min(1, f[2]))) * R2D;
      const e0 = Math.max(elMin, fEl - halfDiag), e1 = Math.min(elMax, fEl + halfDiag);
      if (e1 <= e0) return 0;
      // azimuth span: wider near the zenith; if the frame reaches a pole take everything
      const cosMin = Math.cos(Math.max(Math.abs(e0), Math.abs(e1)) * D2R);
      const span = (Math.abs(fEl) + halfDiag >= 89 || cosMin < 0.05) ? 180 : Math.min(180, halfDiag / cosMin + 1);
      const j0 = Math.max(0, Math.floor((elMax - e1) * ppd)), j1 = Math.min(PH - 1, Math.ceil((elMax - e0) * ppd));
      const i0 = Math.round((fAz - span) * ppd), i1 = Math.round((fAz + span) * ppd);
      let wrote = 0;
      for (let j = j0; j <= j1; j++) {
        const el = elMax - (j + 0.5) / ppd, ce = Math.cos(el * D2R), se = Math.sin(el * D2R);
        for (let ii = i0; ii <= i1; ii++) {
          const i = ((ii % PW) + PW) % PW;
          const az = (i + 0.5) / ppd - offset;                                        // back to the sensor's frame
          const vx = Math.sin(az * D2R) * ce, vy = Math.cos(az * D2R) * ce, vz = se;
          const a = vx * f[0] + vy * f[1] + vz * f[2];
          if (a < 0.2) continue;
          const X = (vx * r[0] + vy * r[1] + vz * r[2]) / a, Y = (vx * u[0] + vy * u[1] + vz * u[2]) / a;
          const px = cx + X * fpx, py = cy - Y * fpx;
          if (px < 0 || py < 0 || px >= W - 1 || py >= H - 1) continue;
          const d = Math.hypot(X, Y), k = j * PW + i;
          if (d >= this.best[k]) continue;
          // bilinear sample
          const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, o = (y0 * W + x0) * 4, o2 = o + W * 4;
          const q = k * 4;
          for (let c = 0; c < 3; c++) {
            this.rgba[q + c] = (data[o + c] * (1 - fx) + data[o + 4 + c] * fx) * (1 - fy) + (data[o2 + c] * (1 - fx) + data[o2 + 4 + c] * fx) * fy;
          }
          this.rgba[q + 3] = 255; this.best[k] = d; wrote++;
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

  const api = { Pano };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Pano = api;
})(typeof window !== 'undefined' ? window : globalThis);
