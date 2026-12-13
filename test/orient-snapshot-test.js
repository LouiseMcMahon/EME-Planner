// Exact numbers from js/orient.js (rotation matrices, camera basis, azimuth/elevation, pixel rays), compared with stored snapshots (see test/snap.js).
// Run: node test/orient-snapshot-test.js
const O = require('../js/orient.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const angles = [[0, 0, 0], [30, 0, 0], [0, 40, 0], [0, 0, 25], [10, 20, 30], [100, 90, 0], [200, 60, -15], [310, 120, 45], [359, 80, 10], [45, -30, 60], [123, 17, -88]];
const M1 = [2, 3, 5, 7, 11, 13, 17, 19, 23], M2 = [29, 31, 37, 41, 43, 47, 53, 59, 61];
snap('dense matrix products', [O.matMul(M1, M2), O.matMul(M2, M1), O.matVec(M1, [2, 3, 5]), O.matVec(M2, [-1, 0.5, 7])]);
snap('rotation matrices', angles.map(a => O.rotMatrix(...a)));
snap('camera basis', [].concat(...angles.map(a => [0, 90, 270, 180, undefined, null].map(s => O.cameraBasis(...a, s)))));
snap('azimuth and elevation', [[0, 1, 0], [1, 0, 0], [0, -1, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, 1, 1], [-2, 3, 0.5], [0.001, 0, 1], [3, 4, 12], [0, 0, 1e-9], [1e-9, 1e-9, 5], [-3, -4, -12], [0, 5, 5], [5, 0, -5]].map(O.azEl));
const clampCases = [[0, 0, 1 + 1e-12], [0, 0, -1 - 1e-12]].map(v => O.azEl(v));
snap('azel at the poles', clampCases);
const b = O.cameraBasis(20, 80, 5, 0);
snap('pixel rays', [[100, 100], [0, 0], [200, 150], [50, 120], [199.5, 0.5], [100, 300], [-40, 90]].map(([x, y]) => O.pixelRay(b, x, y, 100, 100, 150)).concat([O.pixelRay(b, 10, 20, 100, 100, 50), O.pixelRay(O.cameraBasis(200, 60, -15, 90), 30, 140, 90, 120, 120)]));
const dirs = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 1, 1], [-1, 0, 0], [0.6, 0.8, 0], [0.8, 0.6, 0]];
const pairs = []; for (const a of dirs) for (const c of dirs) pairs.push(O.angleBetween(a, c));
snap('angle between', pairs.concat([O.angleBetween([1, 0, 0], [1 + 1e-12, 0, 0]), O.angleBetween([1, 0, 0], [-1 - 1e-12, 0, 0]), O.angleBetween([2, 0, 0], [0, 3, 0]), O.angleBetween([0.1, 0.2, 0.3], [0.3, -0.2, 0.1])]));
snap('norm360', [0, 360, 720, 359.9, -0.1, -360, -361, 1e-9, 725.5, -725.5, 180].map(O.norm360));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All orient snapshot tests passed');
