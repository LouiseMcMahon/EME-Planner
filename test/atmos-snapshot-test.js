// Exact numbers from js/atmos.js (ITU-R P.676 gas absorption and the noise it adds), compared with stored snapshots (see test/snap.js).
// If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/atmos-snapshot-test.js
const A = require('../js/atmos.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('data', [A.REF, A.TM, Object.keys(A)]);
const fs = [1, 1.5, 10, 22, 22.235, 30, 50, 53.9, 54, 54.1, 57, 58, 59.7, 60, 60.1, 61, 62, 62.1, 64, 66, 66.1, 100, 118.75, 119.9, 120, 120.1, 150, 183.31, 200, 300, 350];
const conds = [[1013, 15], [1013, 0], [1013, -20], [1013, 40], [900, 15], [500, 5], [1100, 30], [200, -40], [1013, 15, 0], [1013, 15, 20]];
snap('dry air', fs.flatMap(f => conds.map(([p, t]) => A.gammaO(f, p, t))));
snap('water vapour', fs.flatMap(f => conds.map(([p, t, rho]) => A.gammaW(f, p, t, rho === undefined ? 7.5 : rho))));
snap('equivalent heights', fs.flatMap(f => [100, 200, 500, 800, 1013, 1100].flatMap(p => [A.heightO(f, p), A.heightW(f, p)])));
snap('equivalent height of oxygen near 70 GHz', [60, 69, 69.99, 70, 70.01, 80].flatMap(f => [A.heightO(f, 1013), A.heightO(f, 300), A.heightO(f, 100)]));
const mhz = fs.map(f => f * 1000).concat([100, 500, 999.99, 1000, 1000.01, 349999.9, 350000, 350000.1, 0, -5, 432, 902, 1296, 2304, 3400, 5760, 10368, 24048, 47088, 77184]);
snap('zenith', mhz.map(f => A.zenithDb(f)));
snap('zenith with other conditions', [[1296, { p: 800 }], [10368, { t: 0 }], [10368, { rho: 20 }], [24048, { rho: 0 }], [24048, { p: 900, t: 5, rho: 12 }], [47088, {}], [47088, undefined], [47088, null], [77184, { rho: 2 }]].map(([f, o]) => A.zenithDb(f, o)));
const els = [-10, -1.0001, -1, -0.9999, -0.5, 0, 0.1, 1, 2, 3, 4.99, 5, 5.01, 6, 10, 20, 30, 45, 60, 89, 90, 120, NaN];
snap('slant', [1296, 2304, 5760, 10368, 24048, 47088, 77184, 100, 500, 999, 1000, 350000, 351000].flatMap(f => els.map(el => A.slantDb(f, el))));
snap('slant with other conditions', [[10368, 3, { p: 800 }], [10368, 3, { t: -10 }], [10368, 3, { rho: 20 }], [10368, 10, { rho: 20 }], [24048, 0, { rho: 0 }], [24048, 2, { p: 900, t: 5, rho: 12 }], [47088, 4, {}], [47088, 4, null], [47088, 4.99, undefined], [24048, 5, { p: 900 }], [24048, 5.01, { p: 900 }]].map(([f, el, o]) => A.slantDb(f, el, o)));
snap('noise', [1296, 5760, 10368, 24048, 47088, 77184, 70, 144].flatMap(f => [-5, -1, 0, 1, 2, 5, 10, 30, 90].map(el => A.noiseK(f, el))));
snap('noise with other conditions', [[10368, 10, { rho: 25 }], [10368, 10, { t: -20, p: 700 }], [24048, 3, {}], [24048, 3, null]].map(([f, el, o]) => A.noiseK(f, el, o)));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All atmosphere snapshot tests passed');
