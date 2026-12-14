// Exact wording of the link-budget chips and card (js/linkchips.js, js/linkview.js), compared with stored snapshots (see test/snap.js).
// Inputs sit on both sides of every threshold, and exactly on it. Run: node test/chips-snapshot-test.js
const LCH = require('../js/linkchips.js'), LV = require('../js/linkview.js'), LC = require('../js/linkcalc.js'), Link = require('../js/link.js'), M = require('../js/model.js'), AS = require('../js/appstate.js'), PG = require('../js/planpage.js');
const FX = require('./fixtures.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const around = (t, eps = 1e-6) => [t - eps, t, t + eps];
const O = (...o) => Object.assign({}, ...o);

// ---- single chips ----
const ex0 = { point: 0, wxDb: 0, ground: null, groundK: 0, gDb: 0, groundBlocked: false, rainDb: 0, cloudDb: 0, wxK: 0, beam: 5 };
snap('weather chip', [].concat(...around(0.05).map(w => [[w, 0, 0], [w, 0.05, 0], [w, 0, 0.05], [w, 0.05, 0.05], [w, 0.0499, 0.0499], [w, 3, 0.2]].map(([wx, r, c]) => LCH.wxChip(O(ex0, { wxDb: wx + 0.01, rainDb: r, cloudDb: c, wxK: 12.4 })))),
  around(0.5).map(g => LCH.wxChip(O(ex0, { wxDb: g, rainDb: 1, wxK: 0.5 }))), around(2).map(g => LCH.wxChip(O(ex0, { wxDb: g, cloudDb: 1 }))), [LCH.wxChip(O(ex0, { wxDb: 0.05 })), LCH.wxChip(O(ex0, { wxDb: 0.0499 }))]));
snap('pointing chip', [].concat(around(0.05).map(p => LCH.ptChip(O(ex0, { point: p }), { pointErr: 1.5 })), around(0.5).map(p => LCH.ptChip(O(ex0, { point: p, beam: 1.5 }), { pointErr: 2 })), around(1.5).map(p => LCH.ptChip(O(ex0, { point: p, beam: 12 }), { pointErr: 0.5 }))));
snap('fading chip', [].concat(around(1).map(f => LCH.fadeChip({ fade: f, fadeN: 3.456, mIn: 2.25, mOut: -1.5 }, { txS: 60 })), around(3).map(f => LCH.fadeChip({ fade: f, fadeN: 3.456, mIn: 2.25, mOut: -1.5 }, { txS: 1 })),
  around(10).map(n => LCH.fadeChip({ fade: 2, fadeN: n, mIn: 0, mOut: 0 }, { txS: 10 })), around(10).map(t => LCH.fadeChip({ fade: 2, fadeN: 12.5, mIn: 0, mOut: 0 }, { txS: t })), [LCH.fadeChip({ fade: 0, fadeN: 1, mIn: 5, mOut: -5 }, { txS: 47 })]));
snap('atmosphere chip', [].concat(around(0.05).map(a => LCH.atmChip(a, { el: 12.4 })), around(0.5).map(a => LCH.atmChip(a, { el: 3 })), around(2).map(a => LCH.atmChip(a, { el: -4 })), [LCH.atmChip(1.234, { el: 0 }), LCH.atmChip(1.234, { el: 45.6 })]));
const ecb = { beamE: 0, beamP: 0, myBeam: 6.5, pBeam: 2.25, moonR: 0.2575, f0E: 3.2, w50E: 0.4, spreadE: 0, spreadP: 0, dxKnown: true };
snap('narrow beam chip', [].concat(...around(0.05).map(e => around(0.05).map(p => LCH.beamChip(O(ecb, { beamE: e, beamP: p })))), around(1).map(e => LCH.beamChip(O(ecb, { beamE: e, beamP: 0.5 }))), around(3).map(e => LCH.beamChip(O(ecb, { beamE: e, beamP: 0.5 }))), [LCH.beamChip(O(ecb, { beamE: 2, beamP: 0.06, myBeam: 1.5, pBeam: 12 }))]));
snap('echo spread chip', [].concat(...around(0.05).map(e => around(0.05).map(p => LCH.spreadChip(O(ecb, { spreadE: e, spreadP: p }), { wsjt: false }, 50))), around(5).map(f => LCH.spreadChip(O(ecb, { f0E: f, spreadE: 0.5, spreadP: 0.1 }), { wsjt: true }, 5.4)),
  around(1).map(e => LCH.spreadChip(O(ecb, { spreadE: e, spreadP: 2 }), { wsjt: false }, 10)), around(3).map(e => LCH.spreadChip(O(ecb, { spreadE: e, spreadP: 2, dxKnown: false }), { wsjt: true }, 10)), [LCH.spreadChip(O(ecb, { f0E: 0.5, w50E: 0.45 }), { wsjt: true }, 2.7)]));
const me0 = { ts: 120.456, sky: 30.4, moon: 5.55, side: 10, atm: 3.5, tr: 40.2 }, cur0 = { t: Date.UTC(2026, 11, 20, 12) };
snap('system noise chip', [].concat(around(5000).map(f => LCH.noiseChip({ freq: f }, cur0, { me: me0 }, { groundK: 0, wxK: 0 })), around(0.5).map(k => LCH.noiseChip({ freq: 432 }, cur0, { me: me0 }, { groundK: k, wxK: 0 })),
  around(0.5).map(k => LCH.noiseChip({ freq: 432 }, cur0, { me: me0 }, { groundK: 0, wxK: k })), [LCH.noiseChip({ freq: 10368 }, cur0, { me: me0 }, { groundK: 6.5, wxK: 4.5 }), LCH.noiseChip({ freq: 10368 }, { t: Date.UTC(2026, 11, 27, 12) }, { me: me0 }, { groundK: 0, wxK: 0 })]));
const gS = { ground: 'medium' }, gA = { hM: 6 }, gr = { lobeDeg: 1.55, reflKm: 0.4 };
const gcases = [];
for (const S of [{ ground: '' }, gS]) for (const a of [{ hM: 0 }, gA, {}]) for (const el of [-1, 0, 2]) gcases.push(LCH.groundChip(S, a, { el, hz: 7.25 }, O(ex0, { groundBlocked: true })));
for (const g of around(0.05)) for (const k of around(0.5)) for (const ground of [null, gr]) gcases.push(LCH.groundChip(gS, gA, { el: 2 }, O(ex0, { ground, gDb: g, groundK: k })), LCH.groundChip(gS, gA, { el: 2 }, O(ex0, { ground, gDb: -g, groundK: 0 })));
for (const g of [...around(0), ...around(-3), 2.5, -1.5, -7]) for (const km of [...around(1), 12.3, 0.05]) gcases.push(LCH.groundChip(gS, gA, { el: 5 }, O(ex0, { ground: { lobeDeg: 2.5, reflKm: km }, gDb: g, groundK: 8.4 })));
for (const g of ['wet', 'dry', 'sea']) gcases.push(LCH.groundChip({ ground: g }, gA, { el: 5 }, O(ex0, { ground: gr, gDb: 1, groundK: 2 })));
snap('ground chip', gcases);
const pol0 = { linFixed: true, delta: -30.4, mm: { fromPartner: -20.6, toPartner: 25.4 }, plE: 2.25, plIn: 0.5, plOut: 0.8 }, dxs = { name: 'DL<1>' };
const pcases = [];
for (const lin of [true, false]) for (const dx of [null, dxs]) for (const far of [null, { me: 40.4, dx: 55.5, dxOk: true }, { me: 40.4, dx: 0, dxOk: false }]) for (const topo of [undefined, { el: 10 }, { el: 0 }, { el: -3 }]) pcases.push(LCH.polChip({ geo: { dxTopo: topo }, far, pol: O(pol0, { linFixed: lin }) }, dx));
for (const v of [...around(1), ...around(3), 0, 7]) pcases.push(LCH.polChip({ geo: {}, far: null, pol: O(pol0, { plIn: v, plOut: 0 }) }, dxs), LCH.polChip({ geo: {}, far: null, pol: O(pol0, { plIn: 0, plOut: v }) }, dxs));
snap('polarisation chip', pcases);
snap('grades and helpers', [LCH.grade3(0, 1, 3), LCH.grade3(1, 1, 3), LCH.grade3(3, 1, 3), LCH.grade3(5, 1, 3), LCH.chip('k', 'v'), LCH.chip('k', 'v', 'sub', 'good'), LCH.chip('k', 'v', '', ''), LCH.esc('a<b>&"c"\''), LCH.when(1, 'x'), LCH.when(0, 'x')]);

// ---- verdict, notes, Faraday, band table ----
snap('power words', [...around(1000, 0.001), 0, 999.4, 999.6, 1500, 12345].map(LCH.watts));
const hb = { echo: 1.25, pp: 500, pg: 30, pTs: 150 };
snap('headline', [...around(0), -3, 3].map(e => LV.headline(O(hb, { echoM: e, mIn: e, mOut: -e }), 50)));
snap('not usable note', [-1, 0, 1].map(el => LV.notUsable({ el })));
snap('verdict', ['both', 'hearThem', 'theyHearYou', 'neither', 'other'].map(q => LV.verdict(q, { name: 'Q65-60B' })));
const S = AS.defaults(); S.lat = 51.5; S.lon = -0.7; S.freq = 432; S.horizon.el[10] = 20;
const start = Date.UTC(2026, 11, 20), me = AS.meFor(S, S.lat, S.lon, S.horizon), dx = { name: 'DL1ABC', lat: 50, lon: 9 };
const samples = M.analyze({ start, days: 3, stepMin: 10, me, dx: { lat: dx.lat, lon: dx.lon, minEl: 0 }, freq: 432, sunKeep: 15 });
const lk = AS.linkOf(S), modeOf = id => Link.MODES.find(m => m.id === id);
snap('notes', [LV.notes({ freq: 432 }, lk, modeOf('jt65a'), 2.7), LV.notes({ freq: 432 }, O(lk, { mode: 'q65-60b' }), modeOf('q65-60b'), 3), LV.notes({ freq: 432 }, lk, modeOf('q65-60b'), 3), LV.notes({ freq: 144 }, lk, modeOf('cw'), 50), LV.notes({ freq: 1296 }, O(lk, { mode: 'q65-30a' }), modeOf('q65-30a'), 1.5), LV.notes({ freq: 902 }, lk, modeOf('jt65a'), 2.7), LV.notes({ freq: 902 }, lk, modeOf('q65-60b'), 2.7)]);
const fcur = samples.find(s => s.state === 3 && s.el > 15), FC = require('../js/linkcalc.js'), orig = FC.faradayRate;
const fr = (deg, o) => () => ({ r: O({ deg, real: true, vTecu: 20.4, slantTecu: 30.6, pierceLat: 52.4, bparUT: 45.5 }, o && o.r), rate: o && 'rate' in o ? o.rate : -12.4, turns: o && 'turns' in o ? o.turns : 1.26, mins: o && 'mins' in o ? o.mins : 150 });
const far = [];
const fctx = (faraday, iono) => ({ S: O(S, { faraday }), dx, iono });
far.push(LV.faraday(fctx(false, null), fcur, ''), LV.faraday(fctx(true, null), fcur, ''), LV.faraday(fctx(true, null), fcur, 'Busy'), LV.faraday(fctx(false, {}), fcur, ''));
for (const [deg, o] of [[100, {}], [15, {}], [14.99, {}], [90, {}], [89.99, {}], [-200, {}], [5, { r: { real: false } }], [5, { rate: null }], [5, { rate: 0 }], [5, { rate: 7.5 }], [5, { turns: 1 }], [5, { turns: 0.99 }], [5, { mins: 120 }], [5, { mins: 119 }], [5, { mins: 0 }]]) { FC.faradayRate = fr(deg, o); far.push(LV.faraday(fctx(true, {}), fcur, '')); }
FC.faradayRate = () => null; far.push(LV.faraday(fctx(true, {}), fcur, '')); FC.faradayRate = orig;
snap('Faraday chips', far);
const ants = { 144: FX.baseStation(144).ant, 432: FX.baseStation(432).ant, 1296: FX.baseStation(1296).ant };
const bt = [];
for (const a of [{ 432: ants[432] }, { 432: ants[432], 1296: ants[1296] }, ants]) for (const id of ['jt65a', 'cw']) bt.push(LV.bandTable({ S: O(S, { ants: a }), dx, iono: null }, fcur, modeOf(id)));
const BR = FC.bandRows;
for (const m of [...around(3), ...around(0), -7.77, 12.34]) { FC.bandRows = () => [{ f: 144, gain: 15, pw: 100, ts: 200.4, margin: m }, { f: 432, gain: 25, pw: 250, ts: 120.6, margin: m + 1 }]; bt.push(LV.bandTable({ S, dx, iono: null }, fcur, modeOf('jt65a'))); }
FC.bandRows = BR;
snap('band table', bt);

// ---- whole cards: bands, stations, settings, Moon states ----
const cards = [];
const card = (over, curOver, mode, a) => {
  const St = O(S, { ants: { 432: ants[432] } }, over), ctx = { S: St, dx: over.noDx ? null : dx, iono: null }, c = O(fcur, curOver);
  const r = LV.card(ctx, c, a || (St.ants[St.freq]), AS.linkOf(St), modeOf(mode || 'jt65a'), '');
  cards.push(r.html, r.needIono);
};
card({}, {}); card({}, { state: 1, el: 0 }); card({}, { state: 1, el: 5 }); card({}, { state: 0, el: -5 }); card({}, { state: 2 }); card({ noDx: true }, {});
card({ ground: 'medium', ants: { 432: O(ants[432], { hM: 6 }) } }, { el: 3, hz: 0 }); card({ ground: 'wet', ants: { 432: O(ants[432], { hM: 6 }) } }, { el: 3, hz: 9 });
card({ wx: { rain: 8, cloud: 1 } }, {}); card({ wx: { rain: 8 } }, {}); card({ wx: { cloud: 1 } }, {});
card({ ants: { 432: O(ants[432], { pointErr: 3, pol: 'h' }) } }, {}); card({ ants: { 432: O(ants[432], { pol: 'v' }) } }, { el: 20 }); card({ ants: { 432: O(ants[432], { pol: 'c' }) } }, {});
card({ faraday: true }, {}); card({}, {}, 'q65-60b'); card({}, {}, 'cw'); card({}, {}, 'jt4g'); card({}, {}, 'q65-120e');
card({ freq: 144, ants: { 144: ants[144] } }, {}); card({ freq: 1296, ants: { 1296: ants[1296] } }, {}); card({ freq: 10368, ants: { 10368: FX.baseStation(10368).ant } }, {});
card({ ants: { 432: ants[432], 144: ants[144], 1296: ants[1296] } }, {});
card({ link: O(lk, { mode: 'custom', bw: 20, snr: 1 }) }, {}, 'custom'); card({ link: O(lk, { partner: 'custom', pGain: 20, pPw: 100 }) }, {});
card({}, {}, 'jt65a', undefined); card({ ants: {} }, {}, 'jt65a', {}); card({ ants: { 432: { gain: 10 } } }, {}, 'jt65a', { gain: 10 });
snap('whole cards', cards);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All chip snapshot tests passed');
