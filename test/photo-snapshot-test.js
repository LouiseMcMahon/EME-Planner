// Exact results of js/photo.js (sky test, skyline rows, median, elevations, azimuth bins), compared with stored snapshots (see test/snap.js).
// Run: node test/photo-snapshot-test.js
const P = require('../js/photo.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const arr = a => Array.from(a);
const lcg = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ---- sky test on a grid of colours, with thresholds hit exactly ----
const levels = [0, 30, 60, 99, 100, 101, 140, 200, 255], res = [];
for (const r of levels) for (const g of levels) for (const b of levels) res.push(P.isSky(r, g, b, 100) ? 1 : 0);
snap('isSky grid', res.join(''));
snap('isSky limits', [[100, 100, 100, 100], [99, 99, 99, 100], [100, 99, 99, 100], [200, 200, 168, 100], [200, 200, 167, 100], [200, 200, 169, 100], [100, 90, 150, 100], [150, 100, 100, 100], [150, 120, 138, 100], [150, 120, 137, 100], [150, 150, 150, 150], [150, 150, 150, 151], [255, 255, 255, 0], [0, 0, 0, 0], [0, 0, 0, 1], [10, 20, 30, 0], [100, 150, 100, 90], [100, 112, 100, 90], [100, 113, 100, 90], [100, 111, 100, 90], [168, 168, 200, 0], [200, 168, 168, 0], [50, 200, 188, 0], [50, 200, 187, 0], [50, 200, 189, 0], [188, 200, 188, 0], [189, 200, 188, 0]].map(a => P.isSky(...a)));
snap('isSky saturation edge', [[100, 84, 84], [100, 84, 85], [100, 83, 100], [1000, 840, 841], [100, 86, 100], [100, 85, 100], [100, 84, 100]].map(c => [P.isSky(...c, 0), P.isSky(c[0], c[1] + 1, c[2], 0), P.isSky(c[0], c[1], c[2] + 1, 0)]));

// ---- skyline rows: a picture with obstructions of chosen heights, sky colour above ----
const SKY = [120, 170, 235, 255], DARK = [30, 60, 30, 255];
const picture = (W, H, tops, noise) => { const d = new Uint8ClampedArray(W * H * 4), r = lcg(3);
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) { const c = y >= tops[x] ? DARK : SKY, i = (y * W + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3]; }
  if (noise) for (let k = 0; k < noise; k++) { const x = Math.floor(r() * W), y = Math.floor(r() * H), i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 20; }
  return d; };
const cases = [[20, 100, i => 60], [20, 100, i => 50 + (i % 5)], [20, 300, i => 100 + (i % 7) * 10], [10, 400, i => 400], [10, 400, i => 0], [10, 400, i => 399], [10, 400, i => 398], [10, 400, i => 397], [10, 400, i => 396], [10, 400, i => 395],
  [10, 100, i => 99], [10, 100, i => 98], [10, 100, i => 97], [10, 100, i => 96], [10, 100, i => 95], [12, 1000, i => 900], [12, 1000, i => 989], [12, 1000, i => 988], [12, 1000, i => 987], [8, 50, i => 20 + i], [1, 10, i => 5], [30, 200, i => (i * 37) % 150]];
snap('skyline rows', cases.map(([W, H, f]) => { const tops = Array.from({ length: W }, (_, i) => f(i)); return arr(P.skylineRows(picture(W, H, tops), W, H, 100)); }));
snap('skyline rows with speckle and thresholds', [[30, 120, 5], [30, 120, 40]].map(([W, H, n]) => [arr(P.skylineRows(picture(W, H, Array.from({ length: W }, (_, i) => 60 + (i % 4)), n), W, H, 100)), arr(P.skylineRows(picture(W, H, Array.from({ length: W }, (_, i) => 60 + (i % 4)), n), W, H, 250))]));
// an obstruction run that breaks off before it is long enough, then a longer one
const gap = (W, H, runs) => { const d = picture(W, H, new Array(W).fill(H)); for (const [x, y0, y1] of runs) for (let y = y0; y < y1; y++) { const i = (y * W + x) * 4; d[i] = DARK[0]; d[i + 1] = DARK[1]; d[i + 2] = DARK[2]; } return d; };
snap('broken runs', [P.skylineRows(gap(4, 100, [[0, 10, 13], [0, 20, 24], [1, 10, 14], [1, 30, 33], [1, 50, 54], [2, 5, 8], [2, 9, 12], [2, 20, 25], [3, 0, 4], [3, 96, 100]]), 4, 100, 100)].map(arr));
snap('run length scales with height', [100, 200, 300, 333, 334, 350, 500, 1000].map(H => arr(P.skylineRows(gap(2, H, [[0, 10, 13 + Math.round(H * 0.012)], [1, 10, 9 + Math.max(4, Math.round(H * 0.012))]]), 2, H, 100))));

// ---- median ----
const mr = lcg(9);
snap('median3', [[], [5], [1, 9], [3, 1, 2], [1, 2, 3], [3, 2, 1], [5, 5, 1, 5, 5], [1, 100, 1, 100, 1], [10, 0, 10, 0, 10, 0], Array.from({ length: 12 }, () => Math.round(mr() * 50)), [2, 7, 4, 4, 1, 9, 3]].map(a => arr(P.median3(Float32Array.from(a)))));
// ---- elevations ----
snap('column elevations', [[Float32Array.from([50, 60, 100, 0, 30]), 5, 50, 100], [Float32Array.from([50, 60, 100, 0, 30]), 5, 25, 80], [Float32Array.from([200, 190]), 2, 360, 100], [Float32Array.from([10, 20, 30]), 3, 36, 40], [Float32Array.from([-20, 5]), 2, 10, 0], [Float32Array.from([0]), 100, 360, 360], [Float32Array.from([300, 0]), 2, 2, 400], [Float32Array.from([0, 1]), 640, 120, 330], [Float32Array.from([9, 8, 7]), 3, 90, 50]].map(([ys, W, s, h]) => arr(P.columnElevations(ys, W, s, h))));
// ---- bins ----
const bins = (col, span, left, bin) => P.toBins(Float32Array.from(col), span, left, bin);
const wave = n => Array.from({ length: n }, (_, i) => (i * 7) % 23 / 2);
snap('bins', [bins(wave(40), 90, 0, 5), bins(wave(40), 90, 350, 5), bins(wave(40), 90, -30, 5), bins(wave(40), 360, 0, 5), bins(wave(40), 360, 200, 10), bins(wave(7), 15, 100, 1), bins(wave(100), 60, 725, 2.5), bins(wave(20), 40, 0, 10), bins(wave(40), 90, 10, 5),
  bins([0, 0, 0], 30, 0, 10), bins([30.24, 30.25, 30.26, 30.74, 30.75, 30.76, 0.24, 0.25, 0.26], 90, 0, 10), bins([1], 10, 5, 5), bins([1, 2], 10, 359, 5), bins([4, 3, 2, 1], 40, 355, 10), bins([5, 1], 20, 0, 10), bins([89.99, 90, 91], 30, 0, 10), bins(wave(37), 123, 77, 3)]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All photo snapshot tests passed');
