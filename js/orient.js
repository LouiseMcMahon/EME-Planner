/* Device orientation maths (W3C DeviceOrientation convention).
 * Earth frame: X east, Y north, Z up. R = Rz(alpha) Rx(beta) Ry(gamma) maps device -> earth.
 * Device frame: X right, Y up the screen, Z out of the screen; the back camera looks along -Z.
 */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const norm360 = x => ((x % 360) + 360) % 360;
  const mm = (A, B) => [
    A[0] * B[0] + A[1] * B[3] + A[2] * B[6], A[0] * B[1] + A[1] * B[4] + A[2] * B[7], A[0] * B[2] + A[1] * B[5] + A[2] * B[8],
    A[3] * B[0] + A[4] * B[3] + A[5] * B[6], A[3] * B[1] + A[4] * B[4] + A[5] * B[7], A[3] * B[2] + A[4] * B[5] + A[5] * B[8],
    A[6] * B[0] + A[7] * B[3] + A[8] * B[6], A[6] * B[1] + A[7] * B[4] + A[8] * B[7], A[6] * B[2] + A[7] * B[5] + A[8] * B[8]];
  const mv = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];

  function rotMatrix(alpha, beta, gamma) {
    const a = alpha * D2R, b = beta * D2R, g = gamma * D2R;
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
    const Rz = [ca, -sa, 0, sa, ca, 0, 0, 0, 1];
    const Rx = [1, 0, 0, 0, cb, -sb, 0, sb, cb];
    const Ry = [cg, 0, sg, 0, 1, 0, -sg, 0, cg];
    return mm(Rz, mm(Rx, Ry));
  }

  // World-frame basis of the *displayed* camera image: f = forward, r = image right, u = image up.
  // screenAngle = screen.orientation.angle (0 portrait, 90/270 landscape).
  function cameraBasis(alpha, beta, gamma, screenAngle) {
    const R = rotMatrix(alpha, beta, gamma), o = (screenAngle || 0) * D2R;
    return {
      f: mv(R, [0, 0, -1]),
      r: mv(R, [Math.cos(o), -Math.sin(o), 0]),
      u: mv(R, [Math.sin(o), Math.cos(o), 0]),
    };
  }

  function azEl(v) {
    const m = Math.hypot(v[0], v[1], v[2]);
    return { az: norm360(Math.atan2(v[0], v[1]) * R2D), el: Math.asin(Math.max(-1, Math.min(1, v[2] / m))) * R2D };
  }

  // Direction seen by image pixel (x, y) given principal point (cx, cy) and focal length fpx (pixels)
  function pixelRay(b, x, y, cx, cy, fpx) {
    const X = (x - cx) / fpx, Y = (cy - y) / fpx;
    return azEl([b.f[0] + X * b.r[0] + Y * b.u[0], b.f[1] + X * b.r[1] + Y * b.u[1], b.f[2] + X * b.r[2] + Y * b.u[2]]);
  }

  const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * R2D;

  const api = { matMul: mm, matVec: mv, rotMatrix, cameraBasis, azEl, pixelRay, angleBetween, norm360 };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Orient = api;
})(globalThis);   // globalThis is window in a browser
