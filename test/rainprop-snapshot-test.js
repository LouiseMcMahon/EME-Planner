// Exact numbers from js/rainprop.js (ITU-R P.838 rain, P.840 cloud, absorber noise), compared with stored snapshots (see test/snap.js).
// If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/rainprop-snapshot-test.js
const R = require('../js/rainprop.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('data', [R.P838, R.RE_EFF, R.P840_A, R.T_MEDIUM, Object.keys(R)]);
const fG = [1, 1.296, 2.304, 3.4, 5.76, 10.368, 24.048, 47.088, 77.184, 100, 1000];
snap('rain coefficients', fG.map(R.rainCoeffs));
snap('rain k and alpha', fG.flatMap(f => [0, 10, 30, 60, 90].flatMap(el => [0, 45, 90].map(tau => R.rainKAlpha(f, el, tau)))));
snap('polarisation tilt', ['h', 'v', 'c', 'adj', undefined, null, 'x'].map(R.tauFor));
snap('slant path', [[30, 0, 3], [30, 0.1, 3], [5, 0, 3], [0, 0, 3], [-5, 0, 3], [90, 0, 3], [90, 0.2, 5], [45, 1, 1], [45, 1, 0.5], [45, 3, 3], [45, 3, 2], [20, 0, 0.0001], [10, 0.5, 4.5], [1, 0, 10], [60, 2, 2.0001], [0.5, 0, 3]].map(a => R.slantKm(...a)));
const rain = [];
for (const f of [144, 432, 902, 999, 1000, 1001, 1296, 2304, 5760, 10368, 24048, 47088]) for (const r of [0, 1, 5, 25, 100]) for (const el of [3, 30, 90]) for (const pol of ['h', 'v', 'c']) rain.push(R.rainDb(f, r, el, pol, 3));
snap('rain attenuation', rain);
snap('rain attenuation details', [[1296, 10, -10, 'h', 3, 0], [1296, 10, 0, 'h', 3, 0], [1296, 10, 20, 'v', 3, 0.5], [1296, 10, 20, 'v', 3, 0], [1296, 10, 20, 'v', 3, undefined], [1296, 10, 20, 'v', 0.4, 0.5], [1296, 10, 20, 'v', 0.5, 0.5], [1296, -5, 20, 'v', 3], [1296, NaN, 20, 'v', 3], [1296, 0.0001, 20, 'v', 3], [999.9, 30, 20, 'v', 3], [1000, 30, 20, 'v', 3], [10368, 30, 20, 'x', 3], [10368, 30, 20, undefined, 3]].map(a => R.rainDb(...a)));
const clouds = [1, 1.296, 3.4, 10.368, 24, 47, 77, 100, 200, 350];
snap('cloud liquid-water absorption', clouds.flatMap(f => [250, 260, 273.75, 280, 300].map(T => R.cloudKl(f, T))));
snap('cloud absorption per mm', clouds.concat([-23.9589, 219.2096, 0, 60]).map(R.cloudKL));
const cloud = [];
for (const f of [144, 999, 1000, 1296, 10368, 47088]) for (const L of [0, 0.1, 1, 5]) for (const el of [-5, 0, 2, 4.99, 5, 5.01, 10, 30, 90]) cloud.push(R.cloudDb(f, L, el));
snap('cloud attenuation', cloud.concat([R.cloudDb(1296, -1, 30), R.cloudDb(1296, NaN, 30), R.cloudDb(1296, 0.0001, 30), R.cloudDb(1296, 1, NaN)]));
snap('absorber noise', [-10, -3, -1, 0, 0.0001, 0.1, 0.5, 1, 3, 10, 30, 100, NaN].map(R.absorbNoiseK));
snap('weather matters', [R.WX_MATTERS, [50, 144, 432, 902, 1000, 1296, 1500, 1800, 2000, 2200, 2304, 2320, 2400, 3400, 5760, 10368, 24048].map(f => [f, R.weatherMatters(f)])]);
const wm = f => R.weatherMatters(f);
check('weather matters: no on the low bands, yes from 2.3 GHz up', !wm(144) && !wm(432) && !wm(1296) && wm(2320) && wm(10368));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All rain and cloud snapshot tests passed');
