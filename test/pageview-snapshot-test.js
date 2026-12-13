// Exact wording of the planner page's tables, hints, legends and lists (js/pageview.js), compared with stored snapshots (see test/snap.js).
// Run: node test/pageview-snapshot-test.js
const PG = require('../js/pageview.js'), Link = require('../js/link.js'), M = require('../js/model.js'), AS = require('../js/appstate.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const O = (...o) => Object.assign({}, ...o);
const f = { fmtD: t => AS.time.date(t, 'utc'), fmtT: t => AS.time.hhmm(t, 'utc'), tzLabel: 'UTC' };

// ---- windows table ----
const day = Date.UTC(2026, 12 - 1, 20);
const win = (o) => O({ t0: day + 3600000, t1: day + 7200000, dur: 3600000, peakT: day + 5400000, maxEl: 40.4, peakAz: 190.6, dxPeak: 33.3, tmin: 120.4, tmax: 180.6, grade: 0, ratio: 2.25, maxLoss: 0, sepMin: 45.5, dop0: -120.4, dop1: 80.6, plDb: 0.4 }, o);
const wins = [win({}), win({ t0: day + 9000000, grade: 1, maxLoss: 2.25, plDb: -0.4 }), win({ t0: day + 86400000 + 100, grade: 2, plDb: 0, dop0: 0 }), win({ t0: day + 2 * 86400000, maxLoss: 0.05 })];
snap('windows table', [PG.windowsTable(wins, false, f), PG.windowsTable(wins, true, f), PG.windowsTable([], false, f), PG.windowsTable([], true, f), PG.windowsTable([wins[0]], false, O(f, { tzLabel: 'local' })), PG.windowsTable([win({ plDb: 0 })], true, f)]);

// ---- now grid ----
const samp = { el: 40.44, az: 190.5, hz: 12.4, ceiling: 14.6, T: 123.4, ratio: 2.25, l: 120.4, b: -30.6, sep: 45.5, sunEl: -10.5, d: 384400, dec: 15.5, dxEl: 22.2, dxAz: 100.5 };
const dxs = { name: 'DL1ABC' }, Sx = { freq: 432, dxMinEl: 5 };
snap('now grid', [PG.nowGrid(samp, dxs, Sx, 123.4, 0.456), PG.nowGrid(samp, null, Sx, -50.5, 1), PG.nowGrid(O(samp, { d: 384400 }), null, Sx, 0, 0), PG.nowGrid(O(samp, { d: 380000 }), null, Sx, 0, 0.994), PG.nowGrid(O(samp, { d: 400000 }), null, Sx, 0, 0.995), PG.nowGrid(O(samp, { d: 3844000 }), { name: '<x>' }, Sx, 1e6, 0.5)]);

// ---- hints ----
snap('beam hint', [{ freq: 144, beam: 10 }, { freq: 1296, beam: 0 }, { freq: 432, beam: 0.5 }, { freq: 10368, beam: 3.25 }].map(PG.beamHint));
snap('antenna hint', [[{ freq: 432 }, {}], [{ freq: 1000 }, {}], [{ freq: 400 }, {}], [{ freq: 432 }, { dish: 3 }], [{ freq: 902 }, {}], [{ freq: 3400 }, {}], [{ freq: 77184 }, { dish: 1 }], [{ freq: 144 }, {}], [{ freq: 50 }, {}], [{ freq: 432 * Math.exp(0.11) }, {}], [{ freq: 432 / Math.exp(0.09) }, {}]].map(([S, a]) => PG.antHint(S, a)));
const saved = Link.BASE[432], saved2 = Link.BASE[144];
const base = [144, 432, 902, 1296, 10368, 47088].map(PG.baseStation);
Link.BASE[432] = O(saved, { hpbw: 2 }); Link.BASE[144] = O(saved2, { hpbw: 1.999 });
base.push(PG.baseStation(432), PG.baseStation(144)); Link.BASE[432] = saved; Link.BASE[144] = saved2;
snap('base station', base);
snap('dish settings', [[3, 144], [3, 432], [1, 10368], [0.1, 144], [35, 299.792458], [34.99, 299.792458], [35.01, 299.792458], [2, 1296], [3, 5760], [0.5, 24048]].map(([D, fr]) => PG.dishSettings(D, fr)));

// ---- legends, lists, summaries ----
snap('legends', [PG.legend.timeline(true), PG.legend.timeline(false), PG.legend.sky()]);
const hz = M.makeHorizon(5, 0); hz.el[3] = 20.4; hz.el[4] = 7;
const S = { lat: 51.5, lon: -0.7, horizon: hz, sites: [{ id: 's1', name: 'Garden <1>', lat: 51.5, lon: -0.7 }, { id: 's2', name: 'Hill', lat: 52, lon: 1 }], activeSite: 's1', stations: [{ name: 'DL1ABC', lat: 50, lon: 9 }, { name: 'G<3>', lat: 51, lon: -1 }], dxSel: 1 };
snap('site options and DX list', [PG.siteOptions(S), PG.siteOptions({}), PG.siteOptions({ sites: [] }), PG.dxListHtml(S), PG.dxListHtml(O(S, { dxSel: -1 })), PG.dxListHtml(O(S, { dxSel: 0 })), PG.dxListHtml({ stations: [], dxSel: -1 })]);
snap('escaping', [PG.esc('a&b<c>d"e\'f'), PG.dxListHtml({ stations: [{ name: '&<>"', lat: 0, lon: 0 }], dxSel: 0 }), PG.siteOptions({ sites: [{ id: 'x', name: '&<>"', lat: 0, lon: 0 }] })]);
snap('observation summary', [PG.obsSummary(S), PG.obsSummary(O(S, { activeSite: null })), PG.obsSummary(O(S, { activeSite: 'nope' })), PG.obsSummary(O(S, { activeSite: 's2', sites: undefined })), PG.obsSummary(O(S, { activeSite: 's2' })), PG.obsSummary({ horizon: M.makeHorizon(5, 0) })]);
snap('sky readout', [PG.skyReadout(S, 120, 30, 100, false), PG.skyReadout(S, 120, 30, 100, true), PG.skyReadout(O(S, { freq: 432, beam: 5 }), 10, 5, 300, false), PG.skyReadout(O(S, { freq: 144 }), 270, 60, 0, true)]);

// ---- QRZ ----
const calls = ['G3XYZ', 'DL1ABC', 'VK2/G3XYZ', 'G3XYZ/P', '', 'ab', 'abc', 'a1b', 'JO22', 'hello', '1234', 'x'.repeat(30), 'W1AW', '1AB', 'AB1', 'ABCDE1', 'ABCD1', 'ABCD12345', 'ABCD123456', 'ABCDE12345', 'G3XYZ/PQRST', 'G3XYZ/PQRS', 'G3XYZ/', '/G3XYZ', 'G3 XYZ', 'G3XYZ ', ' G3XYZ', 'AB/CD1', 'ABCD/EFG1', 'AB1/', 'a1', '1a', 'ab', '11', 'a12', 'ab1'];
snap('callsign test', calls.map(c => PG.looksLikeCall(c)));
const qz = j => PG.qrzResult({ ok: true, json: j });
snap('QRZ results', [PG.qrzResult({ status: 503 }), PG.qrzResult({ ok: false, json: { error: 'bad key' } }), PG.qrzResult({ ok: false }), PG.qrzResult({ ok: false, json: {} }), qz({ lat: null, lon: null, grid: 'zz' }),
  qz({ call: 'G3XYZ', name: 'Pat', lat: 51.5, lon: -0.7, geoloc: 'user' }), qz({ call: 'G3XYZ', lat: null, lon: null, grid: 'JO22', geoloc: 'dxcc' }), qz({ call: 'X', lat: 1, lon: null, grid: 'IO91', geoloc: '' }), qz({ call: 'X', lat: null, lon: 1, grid: 'IO91' }),
  qz({ call: 'X', lat: 0, lon: 0, geoloc: 'state' }), qz({ call: 'X', lat: 10, lon: 20, geoloc: 'zip' }), qz({ call: 'X', lat: 10, lon: 20, geoloc: 'geocode' }), qz({ call: 'X', lat: 10, lon: 20, geoloc: 'DXCC' }), qz({ call: 'X', lat: 10, lon: 20 }), PG.dxAddHint(true), PG.dxAddHint(false)]);

// ---- site comparison ----
const row = (id, name, u, o) => O({ id, name, site: { lat: 51.5, lon: -0.7 }, saved: id !== '', usable: u, good: u / 2, foliage: 0, up: 100, n: 4, longest: 2.25, mutual: u / 3 }, o);
const out = [row('a', 'Alpha<', 40.4, { foliage: 3.4 }), row('b', 'Beta', 20.6, { foliage: 0 }), row('', 'Working', 0, { up: 0, saved: false })];
snap('compare table', [PG.compare.table(out, null, 'a'), PG.compare.table(out, dxs, 'b'), PG.compare.table([out[1]], null, null), PG.compare.table(out, null, ''), PG.compare.table([row('a', 'A', 0, { foliage: 0.4 }), row('b', 'B', 0, { foliage: -1 })], null, 'zz'), PG.compare.table([row('a', 'A', 100, { up: 200 })], null, 'a')]);
snap('compare text', [PG.compare.empty(), PG.compare.hint(0, null, 30), PG.compare.hint(1, null, 30), PG.compare.hint(2, null, 14), PG.compare.hint(3, dxs, 7)]);
snap('compare rows', [PG.compare.rows(O(S, { activeSite: null })), PG.compare.rows(S), PG.compare.rows({ lat: 1, lon: 2, horizon: hz, sites: [], activeSite: null })]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All page view snapshot tests passed');
