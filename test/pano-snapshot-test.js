// Exact output of js/pano.js (which panorama pixels each camera frame paints, and with what colours), compared with stored snapshots (see test/snap.js).
// Run: node test/pano-snapshot-test.js
const O = require('../js/orient.js'), { Pano, frameWindow, cellInFrame } = require('../js/pano.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const field = (az, el) => [128 + 100 * Math.sin(az * Math.PI / 180), 128 + 100 * Math.cos(az * Math.PI / 90), 60 + 3 * (el + 10)];
const frame = (alpha, beta, gamma, o) => { const { W = 40, H = 30, fov = 69, offset = 0, screen = 0 } = o || {}, fpx = (Math.max(W, H) / 2) / Math.tan(fov / 2 * Math.PI / 180);
  const basis = O.cameraBasis(alpha, beta, gamma, screen), data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const r = O.pixelRay(basis, x + 0.5, y + 0.5, W / 2, H / 2, fpx), c = field(O.norm360(r.az + offset), r.el), q = (y * W + x) * 4; data[q] = c[0]; data[q + 1] = c[1]; data[q + 2] = c[2]; data[q + 3] = 255; }
  return { data, W, H, fpx, basis, offset }; };
const state = P => ({ w: P.W, h: P.H, frames: P.frames, ppd: P.ppd, rgba: Array.from(P.rgba), best: Array.from(P.best, v => (v === Infinity ? -1 : v)) });
const sweep = (P, poses, o) => poses.map(([a, b, g]) => P.addFrame(frame(a, b, g, o)));

snap('defaults', [new Pano().ppd, new Pano().elMin, new Pano().elMax, new Pano().W, new Pano().H, new Pano().frames, new Pano(2, 0, 50).W, new Pano(2, 0, 50).H, new Pano(1.5, -5, 20).W, new Pano(1.5, -5, 20).H]);
// frames in different directions: the horizon, tilted up, near the pole, below the bottom, wrapping across north, with offsets and screen turns
const cases = [
  ['horizon', 1, -10, 70, [[0, 90, 0], [40, 90, 0], [80, 90, 0], [350, 90, 0]], {}],
  ['tilted up', 1, -10, 70, [[100, 120, 0], [100, 150, 10], [200, 135, -20]], {}],
  ['zenith', 1, -10, 70, [[0, 180, 0], [90, 175, 0], [250, 170, 5]], { W: 60, H: 40 }],
  ['near the pole', 1, -10, 90, [[0, 175, 0], [180, 178, 0]], { W: 60, H: 40, fov: 100 }],
  ['up at the pole edge', 1, -10, 70, [[0, 170, 0], [120, 168, 0]], { W: 60, H: 40, fov: 110 }],
  ['very wide lens near the pole', 1, -7, 67, [[0, 160, 0], [100, 150, 0]], { fov: 130 }],
  ['wide lens at 50 degrees', 1, -1, 53, [[0, 139, 0], [200, 139, 0]], { fov: 120, W: 60, H: 60 }],
  ['frame reaching the pole inside a lower band', 1, -10, 60.34, [[236.19, 164.97, 0]], { W: 20, H: 15, fov: 100.42 }],
  ['narrow frame just under the pole', 2, 70, 90, [[0, 175.5, 0], [90, 175.5, 0]], { W: 20, H: 20, fov: 8 }],
  ['extremely wide lens', 1, -10, 37.28, [[279.79, 126.55, 0]], { W: 20, H: 15, fov: 156.62 }],
  ['below the band', 1, 10, 70, [[0, 20, 0], [0, 30, 0]], {}],
  ['above the band', 1, -10, 30, [[0, 150, 0], [0, 160, 0]], {}],
  ['wrap through north', 2, -10, 70, [[355, 90, 0], [5, 90, 0], [180, 100, 0]], { W: 30, H: 20 }],
  ['with an offset', 1, -10, 70, [[10, 90, 0], [60, 100, 0]], { offset: 33 }],
  ['negative offset', 1, -10, 70, [[10, 90, 0], [60, 100, 0]], { offset: -50 }],
  ['landscape', 1, -10, 70, [[10, 90, 0], [60, 100, 0]], { screen: 90, W: 50, H: 25 }],
  ['wide lens', 1, -10, 70, [[10, 90, 0], [200, 110, 0]], { fov: 110 }],
  ['narrow lens', 1, -10, 70, [[10, 90, 0], [30, 100, 0]], { fov: 30 }],
  ['fine grid', 4, -10, 70, [[10, 90, 0]], { W: 24, H: 18 }],
  ['coarse grid', 0.5, -10, 70, [[10, 90, 0], [60, 90, 0]], {}],
  ['two bands only', 1, 0, 20, [[0, 90, 0], [90, 100, 0], [180, 110, 0]], {}]];
for (const [name, ppd, lo, hi, poses, o] of cases) { const P = new Pano(ppd, lo, hi), wrote = sweep(P, poses, o); snap('pano ' + name, [wrote, state(P)]); }
// overlapping frames: the pixel nearest a frame's centre wins; painting the same frame again changes nothing
const P2 = new Pano(1, -10, 70), w2 = sweep(P2, [[0, 90, 0], [20, 90, 0], [10, 90, 0], [0, 90, 0], [20, 95, 0]], {}), s2 = state(P2);
snap('overlap', [w2, s2]);
const cov = [[], [0, 40], [-10, 70], [0, 10], [40, 80], [30, 30], [-20, 0], [60, 90], [5, 6]].map(a => P2.coverage(...a));
snap('coverage', [cov, new Pano(1, -10, 70).coverage(), new Pano(1, -10, 70).coverage(0, 40), P2.coverage(), P2.coverage(0)]);
const e = new Pano(2, 0, 40); sweep(e, [[0, 90, 0], [90, 100, 0]], {}); const before = state(e), f0 = e.frames; e.reset();
snap('reset', [before.frames, f0, state(e), e.coverage()]);
// the frame count only goes up for frames that touch the band
const P3 = new Pano(1, 10, 30); sweep(P3, [[0, 20, 0], [0, 100, 0], [0, 130, 0]], {}); snap('frame count', [P3.frames, P3.coverage(10, 30)]);

// ---- the window of a frame, and where one panorama cell lands in a frame ----
const win = [];
for (const [a, b, g, o] of [[0, 90, 0, {}], [100, 120, 0, {}], [0, 180, 0, { W: 60, H: 40 }], [0, 175, 0, { W: 60, H: 40, fov: 100 }], [0, 20, 0, {}], [0, 150, 0, {}], [355, 90, 0, { W: 30, H: 20 }], [10, 90, 0, { offset: 33 }], [10, 90, 0, { offset: -50 }], [10, 90, 0, { fov: 130 }], [10, 90, 0, { fov: 20 }], [200, 140, 0, { W: 20, H: 60 }], [200, 60, 0, {}], [0, 170, 0, { W: 60, H: 40, fov: 110 }], [90, 165, 0, { W: 40, H: 40, fov: 90 }], [0, 160, 0, { fov: 120 }], [0, 160, 0, { fov: 130 }], [0, 139, 0, { fov: 120, W: 60, H: 60 }], [0, 175.5, 0, { W: 20, H: 20, fov: 8 }]]) {
  const fr = frame(a, b, g, o); delete fr.data;
  for (const p of [{ ppd: 1, elMin: -10, elMax: 70, H: 80 }, { ppd: 4, elMin: -10, elMax: 70, H: 320 }, { ppd: 2, elMin: 0, elMax: 30, H: 60 }, { ppd: 2, elMin: -10, elMax: 90, H: 200 }, { ppd: 1, elMin: -7, elMax: 67, H: 74 }, { ppd: 1, elMin: -1, elMax: 53, H: 54 }]) win.push(frameWindow(p, fr));
}
snap('windows', win);
const hand = (f, r, u, W, H, ...more) => ({ basis: { f, r, u }, W, H, fpx: more[0], offset: more[1] || 0 });
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
const at = (fr, ce, se, i, ppd) => cellInFrame({ ppd: ppd || 1 }, fr, i === undefined ? 0 : i, { ce, se });
const std = hand(Y, X, Z, 40, 30, 30, 0.5);
snap('cells', [at(std, 1, 0, 0), at(std, 0.2, 0, 0), at(std, 0.19, 0, 0), at(std, 0.21, 0, 0), at(std, 0.5, 0.25, 0), at(std, 0.5, -0.25, 0), at(std, 1, 0, 3), at(std, 1, 0, 179), at(hand(Y, X, Z, 40, 30, 30, 0), 0.8, 0.6, 0, 2),
  at(hand(Y, Z, X, 2, 40, 2, 0.5), 0.5, -0.25, 0), at(hand(Y, Z, X, 2, 40, 2, 0.5), 0.5, -0.2501, 0), at(hand(Y, Z, X, 4, 40, 2, 0.5), 0.5, 0.25, 0), at(hand(Y, Z, X, 4, 40, 2, 0.5), 0.5, 0.2499, 0), at(hand(Y, Z, X, 4, 40, 2, 0.5), 0.5, 0.2501, 0),
  at(hand(Y, X, Z, 40, 2, 2, 0.5), 0.5, -0.25, 0), at(hand(Y, X, Z, 40, 2, 2, 0.5), 0.5, -0.2501, 0), at(hand(Y, X, Z, 40, 4, 2, 0.5), 0.5, 0.25, 0), at(hand(Y, X, Z, 40, 4, 2, 0.5), 0.5, 0.2499, 0), at(hand(Y, X, Z, 40, 4, 2, 0.5), 0.5, 0.2501, 0), at(hand(Y, X, Z, 40, 4, 2, 0.5), 0.5, -0.25, 0), at(hand(Y, X, Z, 40, 4, 2, 0.5), 0.5, -0.2499, 0), at(hand(Y, X, Z, 40, 4, 2, 0.5), 0.5, -0.2501, 0)]);
// a pixel exactly at the centre (distance 0): painting the same frame twice writes nothing the second time
const PC = new Pano(1, -10, 0.5), cf = frame(0, 90, 0, {}); cf.basis = { f: Y, r: X, u: Z }; cf.offset = 0.5;
snap('exact centre', [PC.addFrame(cf), PC.addFrame(cf), PC.coverage(-10, 0.5), PC.frames]);
const P4 = new Pano(2, -10, 70); sweep(P4, [[0, 90, 0], [30, 100, 0], [200, 90, 0]], {});
snap('coverage on a finer grid', [[[], [0, 40], [-10, 70], [0, 10], [40, 80], [30, 30], [-20, 0], [60, 90], [5, 6], [10.3, 20.7]].map(a => P4.coverage(...a)), new Pano(4, -10, 70).coverage(0, 40)]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All panorama snapshot tests passed');
