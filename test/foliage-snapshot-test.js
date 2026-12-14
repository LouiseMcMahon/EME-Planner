// Exact values from js/foliage.js (ITU-R P.833 woodland interpolation, season, loss), compared with stored snapshots (see test/snap.js).
// If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/foliage-snapshot-test.js
const F = require('../js/foliage.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('data', [F.TYPES, F.DEF_LOSS, F.DEPTHS, F.ITU_WOODLAND, F.AM_FITS, Object.keys(F)]);
const freqs = [1, 50, 70, 100, 105.8, 105.9, 106, 144, 222, 432, 466, 466.475, 466.5, 902, 949, 950, 1296, 1852.2, 1852.3, 2117.5, 2117.6, 2304, 3400, 5760, 10368, 24048, 47088, 77184, 1e6, 1e-3];
snap('woodland', freqs.map(f => F.woodland(f)));
snap('woodland at the table points', F.ITU_WOODLAND.map(r => F.woodland(r[0])));
snap('slant and Weissberger', freqs.flatMap(f => [[2, 10], [4, 30], [8, 5], [14, 45], [14.001, 90], [15, 0.5]].map(([d, el]) => [F.ituSlant(f, d, el), F.weissberger(f, d)])));
// seasons: both hemispheres, either side of every edge
const day = (m, d, h) => Date.UTC(2026, m, d, h || 12);
const dates = [[0, 1], [3, 23], [3, 24], [3, 25], [3, 26], [9, 14], [9, 15], [9, 16], [9, 17], [11, 31], [5, 21], [1, 28], [2, 1]].map(([m, d]) => day(m, d));
const seasons = [];
for (const t of dates) for (const lat of [51, 0, -0.001, -34, 89, -89]) seasons.push(F.seasonAt(t, lat, 'auto'), F.seasonAt(t, lat, undefined));
snap('seasons', seasons);
// every day of a year, for latitudes across the clamps and the tropics edge: catches a shifted edge by a single day
const everyDay = (year, lat) => Array.from({ length: year % 4 ? 365 : 366 }, (_, i) => (F.seasonAt(Date.UTC(year, 0, 1 + i, 12), lat, 'auto') === 'leaf' ? 'L' : 'b')).join('');
snap('season every day', [2026, 2024].flatMap(y => [57.5, 52, 45, 40, 30, 29, 25, 23.45, 60.6, 61, 75, -23.45, -25, -30, -34, -52, -57.5, -75].map(lat => everyDay(y, lat))));
// tropics: either side of the edge and well inside it, both hemispheres, summer and winter
snap('seasons in the tropics', [day(0, 15), day(6, 15)].flatMap(t => [0, 5, -5, 23.43, -23.43, F.TROPICS_DEG, -F.TROPICS_DEG, 23.45, -23.45, 30, -30].map(lat => F.seasonAt(t, lat, 'auto'))));
snap('season settings', [['leaf', 'bare', 'auto', 'x', undefined, null, ''].map(s => F.seasonAt(day(0, 1), 51, s)), ['leaf', 'bare'].map(s => F.seasonAt(day(6, 1), -34, s)), ['leaf', 'bare'].map(s => F.seasonAt(day(6, 1), 51, s)), ['leaf', 'bare'].map(s => F.seasonAt(day(0, 1), -34, s))]);
snap('season in leap years and at midnight', [Date.UTC(2024, 3, 24, 0), Date.UTC(2024, 3, 24, 23, 59), Date.UTC(2024, 3, 25, 0), Date.UTC(2024, 3, 25, 1), Date.UTC(2024, 9, 14, 23, 59), Date.UTC(2024, 9, 15, 0), Date.UTC(2025, 3, 24, 12), Date.UTC(2025, 3, 25, 12), Date.UTC(2025, 9, 15, 12), Date.UTC(2025, 9, 16, 12), Date.UTC(2024, 11, 31, 12), Date.UTC(2025, 0, 1, 0)].map(t => [F.seasonAt(t, 52, 'auto'), F.seasonAt(t, -52, 'auto')]));
const loss = [];
for (const ty of [0, 1, 2, undefined, null, 3]) for (const season of ['leaf', 'bare', 'x']) for (const f of [144, 432, 1296, 5760]) loss.push(F.lossDb(ty, f, season));
snap('loss', loss);
snap('loss with tables and depths', [[1, 432, 'leaf', { depth: 8 }], [1, 432, 'leaf', { depth: 8 }, 2], [1, 432, 'leaf', undefined, 30], [1, 432, 'leaf', undefined, 0], [1, 432, 'leaf', undefined, -3], [1, 432, 'bare', { decid_bare: 0.3 }], [1, 432, 'leaf', { decid_leaf: 2 }], [2, 432, 'leaf', { evergreen: 3 }], [2, 432, 'bare', { evergreen: 3, decid_bare: 9 }],
  [1, 432, 'leaf', null], [1, 432, 'leaf', {}], [1, 432, 'leaf', { depth: 0 }], [1, 432, 'leaf', { depth: 0 }, 5], [1, 100000, 'leaf'], [1, 50, 'leaf', { depth: 1000 }], [2, 77184, 'leaf', { depth: 100, evergreen: 5 }]].map(a => F.lossDb(...a)));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All foliage snapshot tests passed');
