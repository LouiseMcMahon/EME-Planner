// Exact sky noise numbers from js/skymap.js (408 MHz map, scaling, beam smoothing, cold and hot patches, grades), compared with stored snapshots
// (see test/snap.js). If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/skymap-snapshot-test.js
const S = require('../js/skymap.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('constants', [S.SPEC, S.CMB, S.GRADE, S.haveSkyMap(), Object.keys(S)]);
const pts = [[0, 0], [0, 90], [0, -90], [180, 0], [359.9, 0.1], [0.1, -0.1], [90, 45], [270, -45], [123.4, 56.7], [-10, 10], [370, -10], [720.5, 33.3], [1e3, 5], [0, 89.9], [0, -89.9], [0.5, 0.5], [359.5, -0.5], [10, 89], [200, -89], [45.25, 12.75], [300, 60], [120, -60], [0, 89.5], [0, 90.5], [0, -91], [0, 120]];
const beams = [0, undefined, null, 0.3, 0.31, 14.5];
snap('beam key', [0, 0.3, 0.74, 0.75, 0.76, 1.24, 1.25, 1.26, 3.14, 14.49, 14.5, 119.7, 119.99, 120, 120.3, 150, 1e9, -5, NaN, undefined].map(S.smoothKey));
snap('map without smoothing', pts.map(([l, b]) => [S.t408(l, b), S.t408(l, b, 0), S.t408(l, b, undefined), S.t408(l, b, 0.3)]));
snap('analytic stand-in', pts.concat([[180, 0], [90, 0], [0, 45], [270, 10], [60, -5], [200, 30]]).map(([l, b]) => S.t408Analytic(l, b)));
snap('smoothed map', beams.flatMap(beam => [[0, 0], [0, 90], [180, 0], [123.4, 56.7], [270, -45], [359.9, 0.1], [-10, 10], [45.25, 12.75], [0, -89.9], [300, 60]].map(([l, b]) => S.t408(l, b, beam))));
snap('sky temperature', [50, 70, 144, 222, 408, 432, 1296, 10368, 77184].flatMap(f => [0, 0.31].flatMap(beam => [[0, 0], [123.4, 56.7], [270, -45], [0, 90]].map(([l, b]) => S.tSky(l, b, f, beam)))));
snap('cold sky', [50, 144, 432, 1296, 10368].flatMap(f => beams.slice(0, 5).concat(1.5).map(beam => S.tCold(f, beam))));
snap('sky ratio', [144, 432, 2304].flatMap(f => [0, 0.31].flatMap(beam => pts.slice(0, 12).map(([l, b]) => S.skyRatio(l, b, f, beam)))));
snap('cold patches', [[], [1], [3, 25], [5, 10], [3, 60], [0], [10, 5]].map(a => S.coldSpots(...a)));
snap('hot patches', [[], [3, 14, 8], [5, 10, 20], [3, 60, 8], [2, 0, 0], [0], [3, 14, 60], [3, 14, 89]].map(a => S.hotSpots(...a)));
snap('cold patches are cached', [S.coldSpots(3, 25) === S.coldSpots(3, 25), S.hotSpots(3, 14, 8) === S.hotSpots(3, 14, 8), S.coldSpots(3, 25) === S.coldSpots(3, 26)]);
snap('cell size', [0, 1, 1.99, 1.9999, 2, 2.0001, 5.99, 5.9999, 6, 6.0001, 10, 100, -1, NaN, undefined].map(S.stepFor));
// block average of a made-up 1-degree map, and one cell of the smoothing on small made-up grids (each limit hit exactly)
const R2D = 180 / Math.PI, D2R = Math.PI / 180;
const fakeMap = { v: Float32Array.from({ length: 360 * 180 }, (_, k) => 20 + ((k * 7) % 13) + Math.floor(k / 360) % 5 + (k % 360) / 90) };
snap('block average', [[360, 180, 1], [180, 90, 2], [120, 60, 3], [72, 36, 5], [90, 45, 4]].map(([n, m, k]) => Array.from(S.blockAverage(fakeMap, n, m, k))));
const grid = (n, m, step, sigma, reach, rj) => ({ cv: Float32Array.from({ length: n * m }, (_, k) => 10 + ((k * 5) % 11) + (k % n) / 3 + Math.floor(k / n)), n, m, step, sigma, reach, rj });
const allCells = g => { const o = []; for (let j = 0; j < g.m; j++) for (let i = 0; i < g.n; i++) o.push(S.smoothCell(g, j, i)); return o; };
snap('smoothing cells', [grid(12, 6, 30, 40, 120, 4), grid(12, 6, 30, 10, 30, 1), grid(12, 6, 30, 20, 60, 2), grid(12, 6, 30, 80, 400, 13), grid(12, 6, 30, 5, 10, 1), grid(90, 45, 4, 6, 18, 5), grid(90, 45, 4, 3, 10, 3), grid(8, 4, 45, 30, 90, 2), grid(8, 4, 45, 30, 90, 9)].map(allCells));
const exactReach = (n, m, step, j, di, dj) => { const b0 = -90 + (j + 0.5) * step, b1 = -90 + (j + dj + 0.5) * step, cd = Math.sin(b0 * D2R) * Math.sin(b1 * D2R) + Math.cos(b0 * D2R) * Math.cos(b1 * D2R) * Math.cos((di * step) * D2R); return Math.acos(Math.max(-1, Math.min(1, cd))) * R2D; };
const reaches = [[1, 0], [-1, 0], [0, 1], [1, 1], [2, 0]].map(([di, dj]) => exactReach(12, 6, 30, 2, di, dj));
snap('smoothing at the reach limit', reaches.flatMap(r => [r - 1e-9, r, r + 1e-9].map(reach => S.smoothCell(grid(12, 6, 30, 40, reach, 4), 2, 3))));
// the sorted patches, counted: which grid points are candidates, and how the separation limit is applied
snap('patch candidates', [[1e6, -1, 86], [1e6, -1, 86.5], [1e6, -1, 87], [1e6, -1, 88], [1e6, -1, 88.5]].map(a => S.hotSpots(...a).length));
{ const all = S.hotSpots(1e6, -1, 86.5), d = S.sepDegBetween(all[0], all[1]);
  snap('patch separation at the limit', [d, S.hotSpots(1e6, d, 86.5).slice(0, 4), S.hotSpots(1e6, d - 1e-9, 86.5).slice(0, 4), S.hotSpots(1e6, d + 1e-9, 86.5).slice(0, 4)]); }
// cache keys must tell different requests apart
snap('patch cache keys', [S.hotSpots(1, 14, 80), S.hotSpots(11, 4, 80), S.hotSpots(3, 14, 80), S.hotSpots(3, 1, 480), S.coldSpots(1, 25), S.coldSpots(12, 5), S.hotSpots(3, 25, 0), S.coldSpots(3, 25), S.hotSpots(3, 25, 8)]);
snap('separation between points', [[{ l: 0, b: 0 }, { l: 90, b: 0 }], [{ l: 10, b: 20 }, { l: 10, b: 20 }], [{ l: 0, b: 90 }, { l: 0, b: -90 }], [{ l: 350, b: 10 }, { l: 10, b: 10 }], [{ l: 0, b: 45 }, { l: 180, b: 45 }]].map(([o, p]) => S.sepDegBetween(o, p)));
// the module without its map file: the analytic stand-in
{ const fs = require('fs'), path = require('path'), mod = { exports: {} };
  new Function('module', 'require', fs.readFileSync(path.join(__dirname, '..', 'js', 'skymap.js'), 'utf8'))(mod, () => { throw new Error('no map'); });
  const N = mod.exports;
  snap('without the map file', [N.haveSkyMap(), [[0, 0], [90, 20], [270, -45], [123.4, 56.7], [180, 0]].map(([l, b]) => [N.t408(l, b), N.t408(l, b, 5), N.tSky(l, b, 1296, 5), N.skyRatio(l, b, 432, 0)]), [50, 432, 10368].flatMap(f => [N.tCold(f), N.tCold(f, 20)]), N.coldSpots(3, 25), N.hotSpots(), N.t408(0, 0) === N.t408Analytic(0, 0)]); }
snap('grades', [0, 1, 2, 2.19, 2.2, 2.2001, 3, 4.99, 5, 5.0001, 6, 100, -1, NaN, Infinity].map(S.gradeOf));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All sky map snapshot tests passed');
