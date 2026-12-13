// Every table and constant exported by js/linktables.js (Handbook tables 30.7 to 30.9 and our additions), compared with stored snapshots (see test/snap.js).
// If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/linktables-snapshot-test.js
const T = require('../js/linktables.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
for (const k of Object.keys(T).filter(k => k !== 'nearestBand').sort()) snap('linktables ' + k, T[k]);
snap('linktables keys', Object.keys(T));
const fs = [1, 40, 50, 60, 70, 100, 144, 180, 222, 300, 432, 600, 902, 1000, 1296, 1700, 2304, 2320, 3000, 3400, 3456, 5000, 5760, 8000, 10368, 17000, 24048, 33000, 47088, 60000, 77184, 100000];
snap('nearest band', fs.map(f => [T.nearestBand(f), T.nearestBand(f, T.BASE), T.nearestBand(f, T.TABLE_LOSS), T.nearestBand(f, { 100: 1, 200: 2, 400: 3 }), T.nearestBand(f, undefined), T.nearestBand(f, null)]));
snap('nearest band edges', [[Math.sqrt(100 * 200), { 100: 1, 200: 2 }], [Math.sqrt(100 * 200) * 0.999999, { 100: 1, 200: 2 }], [Math.sqrt(100 * 200) * 1.000001, { 100: 1, 200: 2 }], [5, { 100: 1 }], [1e12, { 100: 1 }], [100, { 100: 1, 200: 2 }], [200, { 200: 1, 100: 2 }], [150, { 100: 1, 200: 2 }], [149.9, { 100: 1, 200: 2 }], [150.1, { 100: 1, 200: 2 }], [1, {}], [200, { 100: 1, 400: 2 }], [200, { 400: 1, 100: 2 }]].map(([f, t]) => T.nearestBand(f, t)));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All link table snapshot tests passed');
