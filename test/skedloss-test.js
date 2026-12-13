// How good each mutual moment is for a sked (js/skedloss.js): the dB total behind the timeline's mutual bar colours.
// Run: node test/skedloss-test.js
const SL = require('../js/skedloss.js'), M = require('../js/model.js'), Link = require('../js/link.js'), A = require('../js/astro.js'), Atmos = require('../js/atmos.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const near = (a, b, tol) => Math.abs(a - b) <= (tol || 1e-9);

const hz = M.makeHorizon(5, 0), me = { lat: 51.5, lon: -0.7, horizon: hz, margin: 2, minEl: 3, maxLoss: 3, beam: 0, season: 'auto', lossTable: {}, altKm: 0 };
const run = f => M.analyze({ start: Date.UTC(2026, 11, 20), days: 2, stepMin: 4, me, dx: { lat: 40, lon: -75, minEl: 0 }, freq: f, sunKeep: 15 });
const S = { freq: 432, lat: 51.5, lon: -0.7, beam: 20 }, dx = { lat: 40, lon: -75, name: 'W1X' };
const s432 = run(432), m = s432.find(s => s.mutual && s.el > 10);

// ---- options ----
let o = SL.options(S, null, dx);
check('options: no antenna entry uses the band, your beam, the typical receiver, no feed loss and the default polarisation',
  o.f === 432 && o.me.lat === 51.5 && o.me.lon === -0.7 && o.dx.lat === 40 && o.dx.lon === -75 && o.beam === 20 && o.nf === null && o.rxLoss === 0 && o.pol === 'h');
o = SL.options(S, { beam: 12, nf: 0.4, rxLoss: 0.3, pol: 'c' }, dx);
check('options: your antenna entry wins', o.beam === 12 && o.nf === 0.4 && o.rxLoss === 0.3 && o.pol === 'c');
check('options: a noise figure of 0 is kept (not the typical receiver)', SL.options(S, { nf: 0 }, dx).nf === 0);
check('options: no beam anywhere is 0', SL.options({ freq: 1296, lat: 0, lon: 0 }, {}, dx).beam === 0 && SL.options({ freq: 1296, lat: 0, lon: 0 }, {}, dx).pol === 'c');

// ---- parts: each one is the documented formula ----
const base = SL.options(S, { pol: 'c' }, dx), p = SL.parts(m, base), jd = A.julian(m.t);
check('parts: path loss is Handbook eq. 2 at the real Moon distance', near(p.path, Link.pathLossDb(432, m.d)));
check('parts: foliage is the sample\'s loss (0 when clear)', p.foliage === 0 && SL.parts(Object.assign({}, m, { loss: 2.5 }), base).foliage === 2.5);
check('parts: atmosphere at both ends (0 below 1 GHz)', p.atm === 0);
const m10 = run(10368).find(s => s.mutual && s.el > 10), p10 = SL.parts(m10, SL.options(Object.assign({}, S, { freq: 10368 }), { pol: 'c' }, dx));
check('parts: atmosphere is P.676 slant loss at your elevation plus the DX station\'s', p10.atm > 0 && near(p10.atm, Atmos.slantDb(10368, m10.el) + Atmos.slantDb(10368, m10.dxEl)));
const tsTyp = Link.systemTemp({ f: 432, skyK: m.T, beam: 20, dKm: m.d, tr: Link.NOISE[432].tr, rxLoss: 0, el: m.el, moonPhase: A.moonPhaseAfterFull(jd) }).ts;
check('parts: noise is 10 log10 Ts with the typical receiver when no noise figure is given', near(p.noise, 10 * Math.log10(tsTyp)));
const pNf = SL.parts(m, Object.assign({}, base, { nf: 1, rxLoss: 0.5 }));
const tsNf = Link.systemTemp({ f: 432, skyK: m.T, beam: 20, dKm: m.d, tr: Link.trFromNf(1), rxLoss: 0.5, el: m.el, moonPhase: A.moonPhaseAfterFull(jd) }).ts;
check('parts: your noise figure and feed loss go into Ts', near(pNf.noise, 10 * Math.log10(tsNf)) && pNf.noise > p.noise);
const low = Object.assign({}, m, { el: -0.5 });
check('parts: the noise uses the Moon\'s elevation (atmosphere noise from 1 GHz up)', near(p10.noise, 10 * Math.log10(Link.systemTemp({ f: 10368, skyK: m10.T, beam: 20, dKm: m10.d, tr: Link.NOISE[10368].tr, rxLoss: 0, el: m10.el, moonPhase: A.moonPhaseAfterFull(A.julian(m10.t)) }).ts)));
check('parts: the noise uses elevation 0 for a refracted Moon just below it', near(SL.parts(low, SL.options(Object.assign({}, S, { freq: 1296 }), { pol: 'c' }, dx)).noise,
  10 * Math.log10(Link.systemTemp({ f: 1296, skyK: m.T, beam: 20, dKm: m.d, tr: Link.NOISE[1296].tr, rxLoss: 0, el: 0, moonPhase: A.moonPhaseAfterFull(jd) }).ts)));
check('parts: circular polarisation has no spatial offset loss', p.pol === 0);
const off = Link.spatialOffsetDeg(A.moonVec(jd), A.gmstDeg(jd), 51.5, -0.7, 40, -75);
for (const pol of ['h', 'v']) check('parts: linear (' + pol + ') loses cos² of the spatial offset', near(SL.parts(m, Object.assign({}, base, { pol })).pol, Link.polLossDb(off)) && Link.polLossDb(off) > 0);
check('parts: the total is the sum', near(pNf.total, pNf.path + pNf.foliage + pNf.atm + pNf.noise + pNf.pol) && near(p10.total, p10.path + p10.foliage + p10.atm + p10.noise + p10.pol));
// Independent cross-check: the Handbook says the Moon's distance changes the path loss by about ±1.1 dB over the month; 40 log10 of the extreme distances gives 2.29 dB.
check('parts: closest to farthest Moon (356 400 to 406 700 km) changes the path part by about 2.2 dB (Handbook: ±1.1 dB)', near(SL.parts(Object.assign({}, m, { d: 406700 }), base).path - SL.parts(Object.assign({}, m, { d: 356400 }), base).path, 2.2, 0.15));

// ---- series ----
const sr = SL.series(s432, base), tot = s432.map(s => (s.mutual ? SL.parts(s, base).total : null)), vals = tot.filter(v => v !== null);
check('series: one entry per sample, null where not mutual', sr.excess.length === s432.length && s432.every((s, i) => (s.mutual ? typeof sr.excess[i] === 'number' : sr.excess[i] === null)));
check('series: best is the lowest total and the excess is measured from it', near(sr.best, Math.min(...vals)) && sr.excess.some(x => x === 0) && sr.excess.every((x, i) => x === null || near(x, tot[i] - sr.best)));
check('series: there is a spread to show', Math.max(...sr.excess.filter(x => x !== null)) > 0.2);
const none = SL.series([{ mutual: false }, { mutual: false }], base);
check('series: no mutual samples gives no best', none.best === null && none.excess.every(x => x === null));
const fake = (tot) => tot.map(v => ({ mutual: v !== null, t: m.t, d: m.d, T: m.T, el: m.el, dxEl: m.dxEl, loss: v }));
const sf = SL.series(fake([3, null, 1, 2, 1]), base);
check('series: the best is found wherever it is, ties included', sf.excess[2] === 0 && sf.excess[4] === 0 && near(sf.excess[0], 2) && near(sf.excess[3], 1) && sf.excess[1] === null);

// ---- colours ----
check('color: best is the first stop, SPAN_DB and beyond the last', SL.color(0) === 'rgb(61,220,132)' && SL.color(SL.SPAN_DB) === 'rgb(239,91,91)' && SL.color(99) === 'rgb(239,91,91)' && SL.color(-1) === 'rgb(61,220,132)');
check('color: green is best, amber halfway, red at SPAN_DB: the planner\'s good / ok / poor colours', SL.color(3) === 'rgb(240,178,50)' && SL.STOPS.join() === '#3ddc84,#f0b232,#ef5b5b');
check('color: halfway between stops is the mix', SL.color(1.5) === 'rgb(151,199,91)' && SL.color(4.5) === 'rgb(240,135,71)');
check('colors: one per entry, null stays null', JSON.stringify(SL.colors([0, null, 6])) === JSON.stringify(['rgb(61,220,132)', null, 'rgb(239,91,91)']));
check('SPAN_DB and the stops', SL.SPAN_DB === 6 && SL.STOPS.length === 3);
check('gradient css lists the stops in order', SL.gradientCss() === 'linear-gradient(90deg,#3ddc84,#f0b232,#ef5b5b)');
check('legend: swatch and words', SL.legend() === '<span><i style="background:' + SL.gradientCss() + '"></i>mutual: best time → 6 dB or more worse</span>');

// ---- note ----
check('note: nothing when not mutual', SL.note(null) === '' && SL.note(undefined) === '');
check('note: the best time', SL.note(0) === ' · the best mutual time in this period' && SL.note(0.04) === SL.note(0));
check('note: how much worse', SL.note(2.345) === ' · 2.3 dB more loss than the best mutual time in this period' && SL.note(0.06) === ' · 0.1 dB more loss than the best mutual time in this period');

// ---- cache ----
const c = SL.cache(), r1 = c.get(s432, base), r2 = c.get(s432, Object.assign({}, base));
check('cache: same samples and equal options give the same result object, with colours', r1 === r2 && r1.colors.length === s432.length && r1.colors[r1.excess.indexOf(0)] === 'rgb(61,220,132)');
const r3 = c.get(s432, Object.assign({}, base, { pol: 'h' }));
check('cache: new options recompute', r3 !== r1 && r3.best > r1.best);
const r4 = c.get(s432.slice(), Object.assign({}, base, { pol: 'h' }));
check('cache: new samples recompute', r4 !== r3 && near(r4.best, r3.best));

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); } else console.log('All sked loss tests passed');
