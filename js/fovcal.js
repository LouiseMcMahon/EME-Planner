/* Camera field-of-view calibration from gyro + image motion.
 * Pan the phone by a known angle (from the orientation sensors); a distant feature shifts by a number of pixels;
 * pixels per radian = focal length in pixels. Measures the *video stream's* real FOV (incl. any stabilisation crop).
 */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // Per-column mean luminance, high-passed (so edges and texture dominate, not overall exposure)
  function profile(data, W, H) {
    const p = new Float32Array(W);
    // Stryker disable next-line EqualityOperator: a write one past the end of a typed array does nothing
    for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let y = 0; y < H; y += 2) { const i = (y * W + x) * 4; s += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; n++; }
      p[x] = s / n;
    }
    const q = new Float32Array(W), R = 8;
    // Stryker disable next-line EqualityOperator: a write one past the end of a typed array does nothing
    for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let k = Math.max(0, x - R); k <= Math.min(W - 1, x + R); k++) { s += p[k]; n++; }
      q[x] = p[x] - s / n;
    }
    return q;
  }

  // dx such that a feature at x in `a` is at x+dx in `b`. Returns { d, q } (q = normalised correlation 0..1)
  function shift(a, b, maxS) {
    const W = a.length, c = new Float32Array(2 * maxS + 1);
    let best = -2, bi = 0;
    for (let d = -maxS; d <= maxS; d++) {
      let sab = 0, saa = 0, sbb = 0;
      for (let x = Math.max(0, d); x < Math.min(W, W + d); x++) { const u = a[x - d], v = b[x]; sab += u * v; saa += u * u; sbb += v * v; }
      const r = sab / (Math.sqrt(saa * sbb) + 1e-9); c[d + maxS] = r;
      if (r > best) { best = r; bi = d + maxS; }
    }
    let d = bi - maxS;
    // Parabolic sub-pixel refinement; at either end of the search a neighbour is missing, den is NaN and the comparison is false
    const y0 = c[bi - 1], y1 = c[bi], y2 = c[bi + 1], den = y0 - 2 * y1 + y2;
    // Stryker disable next-line EqualityOperator: den never lands exactly on 1e-9
    if (Math.abs(den) > 1e-9) d += 0.5 * (y0 - y2) / den;
    return { d, q: best };
  }

  // Rotation of the camera between two poses, measured along the first pose's image-right axis (radians)
  function yawBetween(b1, b2) {
    const x = b2.f[0] * b1.r[0] + b2.f[1] * b1.r[1] + b2.f[2] * b1.r[2];
    const z = b2.f[0] * b1.f[0] + b2.f[1] * b1.f[1] + b2.f[2] * b1.f[2];
    return Math.atan2(x, z);
  }

  class FovCalibrator {
    constructor(opts) {
      this.minStep = (opts && opts.minStepDeg || 3.5) * D2R;
      this.maxS = (opts && opts.maxShift) || 70;
      this.reset();
    }
    reset() { this.pairs = []; this.ref = null; this.span = 0; }
    // frame: { data, W, H, basis }  — call only while the phone is panning steadily
    feed(frame) {
      const prof = profile(frame.data, frame.W, frame.H);
      if (!this.ref) { this.ref = { prof, basis: frame.basis }; return null; }
      const th = yawBetween(this.ref.basis, frame.basis);
      // Stryker disable next-line EqualityOperator: th never equals the step exactly
      if (Math.abs(th) < this.minStep) return null;
      const lim = Math.min(this.maxS, Math.floor(frame.W / 3)), s = shift(this.ref.prof, prof, lim);
      let accepted = false;
      // Stryker disable next-line ArithmeticOperator: d * th and d / th have the same sign
      const opposite = s.d * th < 0;   // the image must move opposite to the pan
      // Stryker disable next-line EqualityOperator: q and |d| never land exactly on their limits
      if (s.q > 0.6 && Math.abs(s.d) < lim - 2 && opposite) {
        this.pairs.push({ th, d: s.d, fpx: -s.d / th }); this.span += Math.abs(th) * R2D; accepted = true;
      }
      this.ref = { prof, basis: frame.basis };
      return { accepted, q: s.q };
    }
    // Long-side FOV in degrees (longPx = length of the frame's long side in the same pixel units)
    estimate(longPx) {
      if (this.pairs.length < 3) return null;
      const f = this.pairs.map(p => p.fpx).sort((a, b) => a - b), med = f[Math.floor(f.length / 2)];
      const lo = f[Math.floor(f.length * 0.25)], hi = f[Math.floor(f.length * 0.75)];
      const fov = x => 2 * Math.atan(longPx / 2 / x) * R2D;
      return { fovDeg: fov(med), spreadDeg: Math.abs(fov(lo) - fov(hi)) / 2, fpx: med, n: this.pairs.length, spanDeg: this.span };
    }
  }

  const api = { profile, shift, yawBetween, FovCalibrator };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FovCal = api;
})(globalThis);   // globalThis is window in a browser
