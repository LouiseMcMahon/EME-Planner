// Exact numbers from js/faraday.js (ray geometry, field along the ray, map interpolation, rotation) on a synthetic ionosphere, compared with stored
// snapshots (see test/snap.js). The measured-night check is in test/faraday-test.js. Run: node test/faraday-snapshot-test.js
const F = require('../js/faraday.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const g = { nlat: 7, nlon: 12, lat0: -90, lon0: -180, dlat: 30, dlon: 30 };
const field = (k, mul) => { const a = []; for (let i = 0; i < g.nlat; i++) for (let j = 0; j < g.nlon; j++) a.push(Math.round(mul * (50 + 20 * Math.sin(i + k) + 30 * Math.cos(j * 0.7 + k) + 5 * i + j))); return a; };
const day = 86400000, t0 = Date.UTC(2026, 11, 12);
const hours = [0, 3, 6, 9, 12, 15, 18, 21];
const data = (o) => Object.assign({ grid: g, scale: 10, latest: t0 + 21 * 3600000, fetched: t0 + 22 * 3600000, maps: hours.map((h, k) => ({ t: t0 + h * 3600000, tec: field(k, 10), hm: field(k, 1).map(v => 250 + v) })) }, o);
const io = new F.Iono(data());
snap('constants', [F.K, Object.keys(F)]);
snap('rotation from tec', [[144, 10, 4e-5], [432, 10, 4e-5], [1296, 50, 3e-5], [50, 100, -2e-5], [432, 0, 4e-5], [432, 10, 0], [144, 5, 1e-6], [10368, 80, 5e-5]].map(a => F.rotationRad(...a)));
const rays = [[0, 0, 0, 90, 350], [0, 0, 0, 45, 350], [51.5, -0.7, 180, 30, 350], [51.5, -0.7, 90, 10, 450], [-33.8, 151.2, 20, 60, 300], [89, 10, 0, 20, 350], [-89, 10, 180, 20, 350], [10, 179, 90, 5, 350], [10, -179, 270, 5, 350], [40, -75, 135.5, 2.5, 400], [0, 0, 360, 45, 350], [0, 0, 45, 45, 0], [45, 90, 300, 85, 250], [-45, -90, 10, 3, 600], [51.5, -0.7, 180, 30, 350.0001]];
snap('pierce', rays.map(r => F.pierce(...r)));
const ms = [Date.UTC(2026, 11, 12, 14), Date.UTC(2020, 0, 1), Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31, 23)];
snap('field along the ray', rays.slice(0, 10).flatMap(r => { const px = F.pierce(...r); return ms.map(t => F.bParallel(px, t)); }));
// map interpolation: before the first map, between maps, after the last (wrapping midnight), exactly on a map, and the real flag
const times = [];
for (const h of [-5, -0.01, 0, 0.01, 1, 2.99, 3, 3.01, 7.5, 12, 20.99, 21, 21.01, 22.5, 23.99, 24, 24.01, 26, 27, 30, 45, 48, 100]) times.push(t0 + h * 3600000);
snap('map at a point', times.flatMap(t => [[52, -2], [0, 0], [-89, 179], [90, 180], [-90, -180], [45.5, 100.25], [10, -179.9], [89.9, 0]].map(([la, lo]) => io.at(la, lo, t))));
const iR = new F.Iono(data({ latest: t0 + 12 * 3600000 }));
const edge = [];
for (const dm of [-24 * 60 - 1, -24 * 60, -24 * 60 + 1, -1, 0, 1, 29, 30, 31, 120]) edge.push(iR.at(52, -2, t0 + 12 * 3600000 + dm * 60000));
snap('real data window', edge);
const reg = { nlat: 5, nlon: 8, lat0: 30, lon0: -20, dlat: 10, dlon: 10 };
const regField = k => { const a = []; for (let i = 0; i < reg.nlat; i++) for (let j = 0; j < reg.nlon; j++) a.push(Math.round(300 + 40 * Math.sin(i * 1.3 + k) + 50 * Math.cos(j * 0.9 + k) + 7 * i + 3 * j)); return a; };
const regional = new F.Iono({ grid: reg, scale: 10, latest: t0 + 9 * 3600000, fetched: t0 + 9 * 3600000, maps: [0, 6, 12].map((h, k) => ({ t: t0 + h * 3600000, tec: regField(k), hm: regField(k + 5).map(v => v - 50) })) });
snap('regional grid', [[30, -20], [35, -15], [45, 0], [50, 40], [30.5, -19.5], [52, 49.9], [40, 25], [40, -25], [55, 10], [29, 0]].flatMap(([la, lo]) => [regional.at(la, lo, t0 + 2 * 3600000), regional.at(la, lo, t0 + 9 * 3600000)]));
snap('map properties', [[io.latest, io.fetched, io.stale], [new F.Iono(data({ stale: true })).stale, new F.Iono(data({ stale: 1 })).stale, new F.Iono(data({ stale: 0 })).stale, new F.Iono(data({ stale: undefined })).stale], new F.Iono(data({ scale: undefined })).at(52, -2, t0 + 5 * 3600000), new F.Iono(data({ scale: 5 })).at(52, -2, t0 + 5 * 3600000), new F.Iono(data({ scale: 0.5 })).at(52, -2, t0 + 5 * 3600000)]);
// maps given in a different order and a single map
const shuffled = data(); shuffled.maps = [shuffled.maps[5], shuffled.maps[0], shuffled.maps[3], shuffled.maps[7], shuffled.maps[1], shuffled.maps[6], shuffled.maps[2], shuffled.maps[4]];
const one = data(); one.maps = [one.maps[2]]; const two = data(); two.maps = [two.maps[1], two.maps[5]];
const dayAfter = data(); dayAfter.maps = dayAfter.maps.map(m => Object.assign({}, m, { t: m.t + day }));
snap('map order and count', [[new F.Iono(shuffled).at(52, -2, t0 + 10 * 3600000)], [new F.Iono(one).at(52, -2, t0 + 1 * 3600000), new F.Iono(one).at(52, -2, t0 + 20 * 3600000)], [new F.Iono(two).at(52, -2, t0 + 2 * 3600000), new F.Iono(two).at(52, -2, t0 + 8 * 3600000), new F.Iono(two).at(52, -2, t0 + 20 * 3600000)], [new F.Iono(dayAfter).at(52, -2, t0 + 10 * 3600000)]]);
const pos = (o) => Object.assign({ lat: 51.5, lon: -0.7, az: 180, el: 30 }, o);
const rot = [];
for (const [p, t, f] of [[pos(), t0 + 5 * 3600000, 144], [pos(), t0 + 5 * 3600000, 432], [pos(), t0 + 12 * 3600000, 1296], [pos({ el: 2 }), t0, 144], [pos({ el: 2.01 }), t0, 144], [pos({ el: 1.99 }), t0, 144], [pos({ el: 10 }), t0 + 20 * 3600000, 144], [pos({ el: -5 }), t0, 144], [pos({ el: 0 }), t0, 144], [pos({ lat: -33.8, lon: 151.2, az: 20, el: 60 }), t0 + 8 * 3600000, 432], [pos({ lat: 0, lon: 0, az: 90, el: 45 }), t0 + 14 * 3600000, 50], [pos({ lat: 80, lon: 170, az: 10, el: 15 }), t0 + 3 * 3600000, 144], [pos({ az: 0 }), t0 + 5 * 3600000, 144], [pos({ az: 270, el: 80 }), t0 + 5 * 3600000, 144]]) rot.push(F.rotation(io, p, t, f));
snap('rotation', rot);
const bad = [];
for (const p of [undefined, null, 0, '', 5, 'x', false, true]) { try { bad.push(F.rotation(io, p, t0, 144)); } catch (e) { bad.push(e.name + ': ' + e.message); } }
snap('rotation with a missing position', bad);
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All Faraday snapshot tests passed');
