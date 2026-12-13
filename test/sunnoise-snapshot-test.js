// Exact numbers from js/sunnoise.js (solar flux, antenna temperature, keep-out angle), compared with stored snapshots (see test/snap.js).
// If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/sunnoise-snapshot-test.js
const S = require('../js/sunnoise.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('data', [S.SUN_FLUX, S.SUN_FLUX_DATES, S.SUN_TB_MM, Object.keys(S)]);
const fs = [1, 50, 144, 200, 244, 245, 246, 300, 409, 410, 411, 432, 610, 902, 1296, 1415, 2304, 2695, 3400, 4995, 5760, 8800, 10368, 15399, 15400, 15401, 20000, 24048, 40000, 47088, 77184, 99930.8193, 299792.458 / 3, 99931, 299792.458 / 1.3, 230608.0,  150000, 230608, 230609, 300000];
snap('flux', fs.map(S.sunFluxSfu));
const beams = [0.3, 1, 2, 5, 10, 18.8, 30], seps = [0, 0.5, 1, 3, 10, 40];
snap('antenna temperature', fs.filter((_, i) => i % 3 === 0).flatMap(f => beams.flatMap(b => seps.map(s => S.sunAntTemp(f, b, s)))));
snap('antenna temperature of narrow beams', [10368, 24048, 47088, 77184, 150000].flatMap(f => [0.05, 0.2, 0.5, 1, 2].map(b => [S.sunAntTemp(f, b, 0), S.sunAntTemp(f, b, 0.25)])));
snap('keep-out', [50, 144, 432, 1296, 3400, 10368, 24048, 77184].flatMap(f => [1, 3, 10].flatMap(b => [30, 85, 300, 3500].flatMap(ts => [S.sunKeepDeg(f, b, ts), S.sunKeepDeg(f, b, ts, 0.5), S.sunKeepDeg(f, b, ts, 0), S.sunKeepDeg(f, b, ts, 1), S.sunKeepDeg(f, b, ts, 3), S.sunKeepDeg(f, b, ts, null)]))));
snap('keep-out where the Sun is quiet', [[50, 18.8, 3500, 0.5], [432, 10.5, 1e9, 0.5], [432, 10.5, 1e6, 0.5], [432, 10.5, 1e4, 0.5], [1296, 5.5, 1e3, 0.5], [10368, 1, 1e5, 0.5]].map(a => S.sunKeepDeg(...a)));
const t0 = S.sunAntTemp(1296, 5.5, 0), exact = 11307.441435452449;
check('threshold exactly met', exact * (10 ** (0.1 * 0.5) - 1) === t0);
snap('keep-out at exactly the allowed rise', [S.sunKeepDeg(1296, 5.5, exact), S.sunKeepDeg(1296, 5.5, exact * 0.999999), S.sunKeepDeg(1296, 5.5, exact * 1.000001)]);
snap('keep-out default', fs.flatMap(f => [S.sunKeepDefault(f), S.sunKeepDefault(f, 0), S.sunKeepDefault(f, -1), S.sunKeepDefault(f, 1), S.sunKeepDefault(f, 5), S.sunKeepDefault(f, 20), S.sunKeepDefault(f, undefined), S.sunKeepDefault(f, NaN)]));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All sun noise snapshot tests passed');
