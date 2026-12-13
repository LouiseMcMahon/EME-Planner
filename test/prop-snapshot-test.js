// Exact numbers from js/prop.js (pointing loss, fading allowance, polarisation mismatch, defaults), compared with stored snapshots (see test/snap.js).
// If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/prop-snapshot-test.js
const P = require('../js/prop.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('constants', [P.GROUND_OPEN_DEG, P.RAIN_H_DEFAULT, P.POINT_K, Object.keys(P).sort()]);
snap('pointing loss', [[0, 10], [1, 10], [5, 10], [10, 10], [-3, 10], [3, 0], [3, -1], [0.001, 10], [1, 0.5], [20, 5], [2.5, 5], [NaN, 5], [3, NaN], [undefined, 5], [3, undefined]].map(a => P.pointingLossDb(...a)));
snap('defaults', [50, 144, 432, 1295.9, 1296, 1296.1, 2304, 10368, 0, -5, NaN].map(P.defaultPol));
snap('looks', [[0, 0], [1, 1], [2.7, 46.8], [50, 1], [-3, 10], [10, -2], [0.5, 100], [100, 0]].map(a => P.looks(...a)));
snap('folding', [0, 45, 89.9, 90, 90.1, 135, 179.9, 180, 180.1, 270, 359, 360, 450, -45, -90, -90.1, -135, -180, -270, -450, 1e6, -1e6, 540].map(P.fold));
const mm = [];
for (const d of [0, 10, -10, 45, 89, 90, 91, 135, 180, -180, 200]) for (const a of [undefined, 0, 30, -20, 100]) for (const b of [undefined, 0, 5, -40]) mm.push(P.polMismatch(d, a, b));
snap('polarisation mismatch', mm);
const a = [1, 2, 3, 5, 10, 25, 100, 1000, 0, -3, 0.5, 1.5, 2.5, 7.3, 46.8, 20000];
snap('incomplete gamma', a.flatMap(s => [0, 0.001, 0.1, 0.5, 1, 2, 3, 5, 10, 50, 500, -1].map(x => P.gammaP(s, x))));
snap('incomplete gamma with a small shape', [0.01, 0.1, 0.25, 0.4, 0.4999, 0.5, 0.5001, 0.75].flatMap(s => [0.001, 0.1, 0.5, 1, 1.4, 2, 10].map(x => P.gammaP(s, x))));
snap('incomplete gamma around the series switch', [1, 2, 5, 10, 50].flatMap(s => [s + 0.9999, s + 1, s + 1.0001].map(x => P.gammaP(s, x))));
snap('fade allowance', a.flatMap(n => [undefined, 0.5, 0.9, 0.99, 0.1, 0, 1, 0.999].map(p => P.fadeAllowanceDb(n, p))));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All propagation extras snapshot tests passed');
