// Exact results of js/model.js (which Moon samples are usable, and the windows they form), compared with stored snapshots (see test/snap.js).
// Run: node test/model-snapshot-test.js
const M = require('../js/model.js'), A = require('../js/astro.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const O = (...o) => Object.assign({}, ...o);
const hz = (fill, bits) => { const h = M.makeHorizon(10, fill); for (const [i, e, ty, dp] of bits || []) { h.el[i] = e; if (ty !== undefined) { h.ty = h.ty || new Array(36).fill(0); h.ty[i] = ty; } if (dp !== undefined) { h.dp = h.dp || new Array(36).fill(0); h.dp[i] = dp; } } return h; };
const rough = hz(0, [[13, 25], [14, 25, 1, 6], [15, 25, 2], [16, 30, 1], [17, 12, 1, 3], [18, 40], [19, 20, 2, 8], [20, 20, 1], [21, 15, 1, 0], [22, 8], [23, 6, 1, 2], [24, 10, 2], [25, 3, 1], [26, 3, 1, 5], [27, 35, 1], [28, 22, 2], [29, 2]]);
const me = { lat: 51.5, lon: -0.7, horizon: rough, margin: 0, minEl: 0, season: 'leaf', maxLoss: 0, beam: 0 };
const t0 = Date.UTC(2026, 11, 12);
const run = (m, extra) => M.analyze(O({ me: m, freq: 432, sunKeep: 5, start: t0, days: 1, stepMin: 60 }, extra));
snap('keys', Object.keys(M).sort());
const meVariants = [{}, { margin: 3 }, { margin: 0.5 }, { minEl: 10 }, { minEl: 25 }, { season: 'bare' }, { season: 'auto' }, { maxLoss: 3 }, { maxLoss: 10 }, { maxLoss: 100 }, { maxLoss: undefined }, { maxLoss: 3, season: 'bare' }, { maxLoss: 6, lossTable: { depth: 10 } }, { maxLoss: 6, lossTable: { evergreen: 3 } }, { beam: 10 }, { beam: 3 }, { refraction: false }, { refraction: true }, { altKm: 1.5 }, { altKm: 0 }, { altKm: undefined }, { lat: -34, lon: 151 }, { lat: 70, lon: 25 }, { lat: 0, lon: 0 }, { horizon: hz(0) }, { horizon: hz(10) }, { horizon: hz(45) }, { horizon: hz(90) }, { maxLoss: 4, minEl: 10, margin: 2 }];
const results = meVariants.map(v => run(O(me, v)));
snap('samples by observer', results);
snap('samples by frequency', [50, 144, 432, 1296, 10368].map(f => run(me, { freq: f })));
snap('samples by sun keep-out', [0, 1, 5, 30, 90, 180, -1, undefined].map(k => run(me, { sunKeep: k })));
snap('samples with a DX station', [{ lat: 40, lon: -75, minEl: 5 }, { lat: 40, lon: -75, minEl: 0 }, { lat: 40, lon: -75, minEl: 30 }, { lat: -34, lon: 151, minEl: 0 }, { lat: -34, lon: 151, minEl: 90 }, { lat: 51.5, lon: -0.7, minEl: 10 }].map(dx => run(me, { dx, days: 2, stepMin: 120 })));
snap('samples with a DX station and no refraction', [run(O(me, { refraction: false }), { dx: { lat: 40, lon: -75, minEl: 5 } }), run(O(me, { refraction: true, altKm: 2 }), { dx: { lat: 40, lon: -75, minEl: 5 } })]);
snap('step and length', [[1, 15], [1, 1440], [2, 720], [0.5, 30], [3, 480], [1, 7], [0, 60]].map(([days, stepMin]) => run(me, { days, stepMin }).map(s => [s.t, s.el, s.state])));
snap('another month', [Date.UTC(2026, 5, 3), Date.UTC(2026, 8, 20), Date.UTC(2027, 2, 1)].map(start => run(O(me, { maxLoss: 3, season: 'auto' }), { start, days: 2, stepMin: 120 })));
// windows
const S = run(me, { days: 5, stepMin: 30 }), Sd = run(me, { days: 5, stepMin: 30, dx: { lat: 40, lon: -75, minEl: 5 } });
const preds = [s => s.state === 3, s => s.state >= 1, s => s.el > 0, s => s.mutual, s => s.state === 3 && s.mutual, s => false, s => true, s => s.grade === 0, s => s.state === 1, s => s.state === 2, s => s.el > 30];
snap('windows', preds.flatMap(p => [M.windows(S, 30, p, 432, me), M.windows(Sd, 30, p, 432, me), M.windows(S, 30, p, 1296, O(me, { lat: -34, lon: 151 }))]));
snap('windows of other sizes', [[S.slice(0, 10), 30], [S.slice(0, 1), 30], [S, 15], [S, 60], [[], 30], [S.slice(5, 6), 30]].map(([s, st]) => M.windows(s, st, x => x.el > 0, 432, me)));
const fake = (t, el, o) => O({ t, el, az: 100, ratio: 2, loss: 0, T: 50, sep: 40, d: 384400, state: 3, grade: 0 }, o);
snap('windows with chosen samples', [
  M.windows([fake(0, 5), fake(60000, 10), fake(120000, 7)], 1, s => s.state === 3, 144, me),
  M.windows([fake(0, 5, { loss: 2 }), fake(60000, 10, { loss: 5, T: 20 }), fake(120000, 7, { T: 90, sep: 3, d: 360000 })], 1, s => true, 144, me),
  M.windows([fake(0, 5, { dxEl: 10 }), fake(60000, 10, { dxEl: 30 }), fake(120000, 7, { dxEl: -20 })], 1, s => true, 144, me),
  M.windows([fake(0, 5, { dxEl: -20 }), fake(60000, 5, { dxEl: -30 })], 1, s => true, 144, me),
  M.windows([fake(0, 5, { dxEl: 0 })], 1, s => true, 144, me),
  M.windows([fake(0, 5, { loss: undefined }), fake(60000, 5, { loss: 0 })], 1, s => true, 144, me),
  M.windows([fake(0, 5, { ratio: 1 }), fake(60000, 5, { ratio: 2.2 }), fake(120000, 5, { ratio: 6 })], 1, s => true, 144, me),
  M.windows([fake(0, 7), fake(60000, 7), fake(120000, 3)], 1, s => true, 144, me),
  M.windows([fake(0, 3, { sep: 999 }), fake(60000, 3, { sep: 1000 })], 1, s => true, 144, me),
  M.windows([fake(0, 3, { d: 400000 }), fake(60000, 3, { d: 356400 }), fake(120000, 3, { d: 384400 })], 2, s => true, 432, me),
  M.windows([fake(0, 1), fake(60000, 1, { state: 1 }), fake(120000, 1), fake(180000, 1, { state: 1 }), fake(240000, 1), fake(300000, 1)], 1, s => s.state === 3, 144, me)]);
// classification at its limits (direct calls: each boundary is hit exactly)
const F = require('../js/foliage.js');
const cls = (c, m, keep, f) => M.classify(O({ el: 20, az: 145, sep: 40, hz: 10, ty: 1, ceiling: 12, t: t0 }, c), O({ lat: 51.5, horizon: rough, margin: 2, minEl: 0, season: 'leaf', maxLoss: 0, lossTable: undefined }, m), f || 432, keep === undefined ? 5 : keep);
const depth145 = M.depthAt(rough, 145), loss145 = F.lossDb(1, 432, 'leaf', undefined, depth145);
const lossBare = F.lossDb(1, 432, 'bare', undefined, depth145), lossEver = F.lossDb(2, 432, 'leaf', undefined, depth145);
const cases = [];
for (const sep of [4.9999, 5, 5.0001, 0, 180]) cases.push(cls({ sep }));
for (const el of [-0.0001, 0, 0.0001, 11.9999, 12, 12.0001]) cases.push(cls({ el }), cls({ el, sep: 1 }));
for (const el of [8, 9.9999, 10, 11.9999, 12]) for (const ml of [0, loss145, loss145 + 1e-9, loss145 - 1e-9, 100]) cases.push(cls({ el, ceiling: 20 }, { maxLoss: ml, minEl: 0 }));
for (const minEl of [7.9999, 8, 8.0001]) cases.push(cls({ el: 8, ceiling: 12 }, { maxLoss: 100, minEl }), cls({ el: 8, ceiling: 12, sep: 1 }, { maxLoss: 100, minEl }));
for (const [season, ml] of [['bare', lossBare], ['bare', lossBare - 1e-9], ['bare', lossBare + 1e-9], ['leaf', lossBare]]) cases.push(cls({ el: 5, ceiling: 12 }, { season, maxLoss: ml }));
for (const ml of [lossEver, lossEver - 1e-9, lossEver + 1e-9]) cases.push(cls({ el: 5, ceiling: 12, ty: 2 }, { maxLoss: ml }));
for (const ty of [0, undefined, 1, 2]) cases.push(cls({ el: 5, ceiling: 12, ty }, { maxLoss: 100 }));
cases.push(cls({ el: 5, ceiling: 12 }, { maxLoss: undefined }), cls({ el: 5, ceiling: 12 }, { maxLoss: 0 }), cls({ el: 5, ceiling: 12, ty: 0 }, { maxLoss: Infinity }));
cases.push(cls({ el: 5, ceiling: 12, t: Date.UTC(2026, 11, 21) }, { season: 'auto', maxLoss: 100 }), cls({ el: 5, ceiling: 12, t: Date.UTC(2026, 6, 21) }, { season: 'auto', maxLoss: 100 }));
cases.push(cls({ el: 5, ceiling: 12 }, { maxLoss: 100, lossTable: { depth: 50 } }, 5, 1296), cls({ el: 5, ceiling: 12, az: 45 }, { maxLoss: 100 }));
snap('classification at its limits', cases);
// DX station at exactly its minimum elevation (the minimum is taken from the same calculation)
{ const t = S.find(s => s.state === 3).t, jd = A.julian(t), td = A.topo(A.moonVec(jd), A.gmstDeg(jd), 40, -75), mk = minEl => ({ lat: 40, lon: -75, minEl });
  const at = (minEl, refraction) => M.analyze({ me: O(me, { refraction, horizon: hz(0), minEl: 0 }), dx: mk(minEl), freq: 432, sunKeep: 0, start: t, days: 1 / 1440, stepMin: 1 })[0];
  const out = [];
  for (const d of [-1e-9, 0, 1e-9]) out.push(at(td.el + d, false));
  const tr = td.el + A.refractionDeg(td.el, 0);
  for (const d of [-1e-9, 0, 1e-9]) out.push(at(tr + d, true));
  snap('DX minimum elevation exactly', out); }
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All model snapshot tests passed');
