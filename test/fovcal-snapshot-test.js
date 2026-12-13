// Exact numbers from js/fovcal.js (column profile, image shift, yaw, calibrator) on small deterministic inputs, compared with stored snapshots
// (see test/snap.js). Run: node test/fovcal-snapshot-test.js
const F = require('../js/fovcal.js'), O = require('../js/orient.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const lcg = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const bytes = (W, H, seed) => { const r = lcg(seed), d = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < d.length; i++) d[i] = i % 4 === 3 ? 255 : Math.floor(r() * 256); return d; };
const arr = a => Array.from(a);

// ---- profile ----
snap('profile', [[1, 1, 1], [2, 3, 2], [5, 4, 3], [17, 2, 4], [18, 7, 5], [40, 9, 6], [9, 1, 7], [8, 5, 8], [3, 40, 9]].map(([W, H, s]) => arr(F.profile(bytes(W, H, s), W, H))));
const solid = (W, H, r, g, b) => { const d = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) { d[4 * i] = r; d[4 * i + 1] = g; d[4 * i + 2] = b; d[4 * i + 3] = 255; } return d; };
snap('profile of single colours', [[255, 0, 0], [0, 255, 0], [0, 0, 255], [90, 160, 30]].map(([r, g, b]) => { const W = 20, d = solid(W, 4, r, g, b); for (let x = 5; x < 12; x++) for (let y = 0; y < 4; y++) { d[(y * W + x) * 4] = 0; d[(y * W + x) * 4 + 1] = 0; d[(y * W + x) * 4 + 2] = 0; } return arr(F.profile(d, W, 4)); }));

// ---- shift ----
const rnd = (n, seed) => { const r = lcg(seed); return Float32Array.from({ length: n }, () => r() - 0.5); };
const shifted = (a, d) => Float32Array.from(a, (_, x) => (a[x - d] === undefined ? 0 : a[x - d]));
const sa = rnd(60, 11), cases = [];
for (const d of [0, 1, -1, 7, -7, 12, -12, 13, -13, 20, -20, 21]) for (const maxS of [12, 20, 30]) cases.push(F.shift(sa, shifted(sa, d), maxS));
const smooth = Float32Array.from({ length: 50 }, (_, x) => Math.exp(-((x - 20) ** 2) / 18));
for (const frac of [0, 0.25, 0.5, 0.75]) cases.push(F.shift(smooth, Float32Array.from({ length: 50 }, (_, x) => Math.exp(-((x - 20 - 3 - frac) ** 2) / 18)), 10));
cases.push(F.shift(new Float32Array(30), new Float32Array(30), 5), F.shift(Float32Array.from([1, 0, 0, 0, 0]), Float32Array.from([0, 0, 0, 0, 1]), 4), F.shift(Float32Array.from([1, 2, 3]), Float32Array.from([1, 2, 3]), 0), F.shift(sa, sa, 1), F.shift(sa, rnd(60, 12), 15));
cases.push(F.shift(Float32Array.from([1, -1, 1, -1, 1, -1]), Float32Array.from([1, -1, 1, -1, 1, -1]), 2), F.shift(Float32Array.from([2, 5, 2, 0, 0]), Float32Array.from([0, 2, 5, 2, 0]), 2));
snap('shift', cases);

// ---- yaw ----
const bs = (a, b, g) => O.cameraBasis(a, b, g, 0);
snap('yaw', [[0, 90, 0, 10, 90, 0], [10, 90, 0, 0, 90, 0], [0, 100, 0, 0, 100, 25], [200, 60, 15, 190, 70, 5], [0, 90, 0, 0, 90, 0], [350, 120, -20, 20, 80, 30], [0, 100, 0, 80, 100, 0], [0, 90, 0, 170, 90, 0]].map(([a, b, g, c, d, e]) => F.yawBetween(bs(a, b, g), bs(c, d, e))));
const fake = (f, r) => ({ f, r });
snap('yaw from raw vectors', [F.yawBetween(fake([0, 0, 1], [1, 0, 0]), fake([0.1, 0.2, 0.9], [1, 0, 0])), F.yawBetween(fake([0, 0, 1], [1, 0, 0]), fake([0.5, 0.2, 0.3], [0, 1, 0])), F.yawBetween(fake([1, 2, 3], [4, 5, 6]), fake([7, 8, 9], [1, 1, 1])), F.yawBetween(fake([0.3, 0.4, 0.5], [0.6, 0.7, 0.8]), fake([0.9, 0.1, 0.2], [0, 0, 0]))]);

// ---- calibrator on a simple world: a bright random scene read through a pinhole camera ----
const vn = (x, y) => { const h = (i, j) => { let k = (i * 374761393 + j * 668265263) | 0; k = (k ^ (k >>> 13)) * 1274126177 | 0; return ((k ^ (k >>> 16)) >>> 0) / 4294967295; };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return (h(i, j) * (1 - sx) + h(i + 1, j) * sx) * (1 - sy) + (h(i, j + 1) * (1 - sx) + h(i + 1, j + 1) * sx) * sy; };
const scene = (az, el) => 255 * (0.7 * vn(az / 3.1, el / 3.1) + 0.3 * vn(az / 1.3 + 50, el / 1.3));
const frame = (basis, fov, W, H, mirror) => { const fpx = (Math.max(W, H) / 2) / Math.tan(fov / 2 * Math.PI / 180), d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const r = O.pixelRay(basis, (mirror ? W - x : x) + 0.5, y + 0.5, W / 2, H / 2, fpx), v = scene(r.az, r.el), i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  return d; };
const run = (opts, fov, W, H, alphas, ...more) => { const [mirror, longPx] = more, cal = new F.FovCalibrator(opts), outs = [];
  for (const a of alphas) { const basis = O.cameraBasis(a, 100, 0, 0); outs.push(cal.feed({ data: frame(basis, fov, W, H, mirror), W, H, basis })); }
  return [outs, cal.pairs, cal.span, cal.estimate(longPx || Math.max(W, H))]; };
const sweep = (from, to, step) => { const a = []; for (let x = from; step < 0 ? x >= to : x <= to; x += step) a.push(x); return a; };
const W0 = 60, H0 = 40;
snap('calibrator default', run(undefined, 69, W0, H0, sweep(0, -30, -1)));
snap('calibrator with options', [run({}, 69, W0, H0, sweep(0, -30, -1)), run({ minStepDeg: 6 }, 69, W0, H0, sweep(0, -30, -1)), run({ minStepDeg: 0 }, 69, W0, H0, sweep(0, -16, -1)), run({ maxShift: 8 }, 69, W0, H0, sweep(0, -30, -1)), run({ maxShift: 200 }, 69, W0, H0, sweep(0, -30, -1))]);
snap('calibrator pan directions and fields of view', [run(undefined, 45, W0, H0, sweep(0, 30, 1)), run(undefined, 100, W0, H0, sweep(0, -30, -1)), run(undefined, 69, W0, H0, sweep(0, -30, -1), true), run(undefined, 69, 48, 64, sweep(0, -30, -1)), run(undefined, 69, 150, 40, sweep(0, -50, -2))]);
snap('calibrator step sizes', [3.4, 3.49, 3.5, 3.51, 4].map(s => run(undefined, 69, W0, H0, sweep(0, -20, -s / 1))));
snap('calibrator number of pairs', [2, 3, 4, 5, 6].map(n => run({ minStepDeg: 2 }, 69, W0, H0, sweep(0, -2 * (n + 0.5) , -2)).slice(1)));
snap('calibrator with large steps and limits', [[22, 60, 40, undefined], [24, 60, 40, undefined], [25, 60, 40, undefined], [26, 60, 40, undefined], [28, 60, 40, undefined], [10, 150, 30, { maxShift: 12 }], [8, 150, 30, { maxShift: 12 }], [6, 150, 30, { maxShift: 12 }], [10, 150, 30, undefined], [10, 60, 40, { maxShift: 3 }], [6, 60, 40, { maxShift: 3 }], [4, 60, 40, { maxShift: 3 }]].map(([s, W, H, o]) => run(o, 69, W, H, sweep(0, -6 * s, -s))));
const still = frame(O.cameraBasis(0, 100, 0, 0), 69, W0, H0), cal = new F.FovCalibrator(), stillOut = [];
for (let a = 0; a > -30; a -= 1) { const basis = O.cameraBasis(a, 100, 0, 0); stillOut.push(cal.feed({ data: still, W: W0, H: H0, basis })); }
snap('calibrator frozen image', [stillOut, cal.pairs, cal.estimate(60)]);
const noisy = new F.FovCalibrator(), nr = lcg(5), nout = [];
for (let a = 0; a > -30; a -= 1) { const basis = O.cameraBasis(a, 100, 0, 0), d = new Uint8ClampedArray(W0 * H0 * 4); for (let i = 0; i < d.length; i++) d[i] = i % 4 === 3 ? 255 : Math.floor(nr() * 256); nout.push(noisy.feed({ data: d, W: W0, H: H0, basis })); }
snap('calibrator on noise', [nout, noisy.pairs, noisy.estimate(60)]);
const rs = new F.FovCalibrator(); rs.feed({ data: still, W: W0, H: H0, basis: O.cameraBasis(0, 100, 0, 0) }); rs.feed({ data: frame(O.cameraBasis(-8, 100, 0, 0), 69, W0, H0), W: W0, H: H0, basis: O.cameraBasis(-8, 100, 0, 0) });
const before = [rs.pairs.length, rs.span, rs.ref !== null]; rs.reset(); snap('reset', [before, rs.pairs, rs.span, rs.ref]);
const est = new F.FovCalibrator(); est.pairs = [{ fpx: 50 }, { fpx: 55 }, { fpx: 60 }]; est.span = 12.5;
const e3 = est.estimate(100); est.pairs.push({ fpx: 40 }); est.pairs.push({ fpx: 80 }); est.pairs.push({ fpx: 52 }); est.pairs.push({ fpx: 70 }); est.pairs.push({ fpx: 45 });
snap('estimate by hand', [new F.FovCalibrator().estimate(100), e3, est.estimate(100), est.estimate(1000), (est.pairs.length = 2, est.estimate(100))]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All FOV snapshot tests passed');
