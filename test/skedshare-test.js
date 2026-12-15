// The shared sked page's calculation (js/skedshare.js): the two stations' settings, the windows, and their ranking. Run: node test/skedshare-test.js
const SS = require('../js/skedshare.js'), M = require('../js/model.js'), AS = require('../js/appstate.js'), Link = require('../js/link.js'), LC = require('../js/linkcalc.js'), SL = require('../js/skedloss.js');
const Share = require('../server/share.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ': ' + extra : '')); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

// ---- the shared station ----
const owner = { lat: 51.5, lon: -0.12, horizon: { bin: 5, el: new Array(72).fill(3) }, margin: 2, minEl: 4, maxLoss: 5, season: 'bare', lossTable: { a: 1 },
  ants: { 144: { gain: 14, pw: 500, nf: 0.5, beam: 30, rxLoss: 0.4 }, 1296: { gain: 30, pw: 100, beam: 8 } } };
const view = Share.publicView(owner, { label: 'G4X', bands: [144, 1296], updatedAt: 'x' });
const O = SS.ownerState(view, 144);
check('owner: position, obstructions and rules come from the shared view', near(O.lat, view.lat) && near(O.lon, view.lon) && O.horizon.el[0] === 3 && O.margin === 2 && O.minEl === 4 && O.maxLoss === 5 && O.season === 'bare' && O.lossTable.a === 1);
check('owner: the band, its beamwidth and its Sun keep-out are the planner\'s own', O.freq === 144 && O.beam === 30 && O.sunKeep === Link.sunKeepDefault(144, 30) && !O.sunKeepUser);
const O2 = SS.ownerState(view, 1296);
check('owner: another band takes that band\'s beamwidth and keep-out', O2.freq === 1296 && O2.beam === 8 && O2.sunKeep === Link.sunKeepDefault(1296, 8) && O2.ants[144].gain === 14);
check('owner: no antenna for a band means beamwidth 0', SS.ownerState(Share.publicView(owner, { label: '', bands: [432], updatedAt: 'x' }), 432).beam === 0);

// ---- the visitor's saved station ----
const raw = { lat: 41.7, lon: -72.7, horizon: { bin: 5, el: new Array(72).fill(0) }, freq: 432, minEl: 3, margin: 1, ants: { 144: { gain: 12, pw: 100, beam: 40 } } };
const S1 = SS.savedState(raw, 144);
check('saved: the visitor\'s settings at the chosen band', S1.freq === 144 && S1.beam === 40 && S1.sunKeep === Link.sunKeepDefault(144, 40) && S1.lat === 41.7 && S1.minEl === 3);
check('saved: nothing usable saved gives null', [null, undefined, 'x', {}, { lat: 1, lon: 1 }, { lon: 1, horizon: {} }, { lat: 1, horizon: {} }, { lat: NaN, lon: 1, horizon: {} }, { lat: 1, lon: NaN, horizon: {} }].every(r => SS.savedState(r, 144) === null));
check('saved: reading does not change what was saved', raw.freq === 432 && raw.beam === undefined);

// ---- the visitor's form ----
const ok = SS.guestState({ loc: 'FN31pr', minEl: '5', gain: '20', pw: '100', txLoss: '0.5', rxLoss: '0.3', nf: '0.4', beam: '12' }, 144);
check('form: a locator and every field give the station', !ok.error && near(ok.S.lat, 41.7292, 1e-3) && ok.S.minEl === 5 && ok.S.freq === 144 && ok.S.beam === 12 && ok.S.sunKeep === Link.sunKeepDefault(144, 12));
check('form: the antenna figures are stored for that band only, and the minimum elevation is not one of them', JSON.stringify(ok.S.ants) === JSON.stringify({ 144: { gain: 20, pw: 100, txLoss: 0.5, rxLoss: 0.3, nf: 0.4, beam: 12 } }));
check('form: lat, lon is accepted too, and everything but the location can be left empty', (() => { const g = SS.guestState({ loc: '41.7, -72.7' }, 432); return !g.error && g.S.lat === 41.7 && g.S.minEl === 0 && JSON.stringify(g.S.ants[432]) === '{}' && g.S.beam === 0; })());
check('form: a missing or bad location is refused', ['', undefined, 'ZZ', '99, 200'].every(l => /locator/.test(SS.guestState({ loc: l }, 144).error || '')) && /locator/.test(SS.guestState({}, 144).error));
check('form: text that is not a number is refused, naming the field', SS.FIELDS.every(([k, label]) => SS.guestState({ loc: 'FN31pr', [k]: 'abc' }, 144).error === 'Enter a number for ' + label + ', or leave it empty.'));
check('form: every field has limits, both ends allowed, outside refused', SS.FIELDS.every(([k, label, lo, hi]) => !SS.guestState({ loc: 'FN31pr', [k]: String(lo) }, 144).error && !SS.guestState({ loc: 'FN31pr', [k]: String(hi) }, 144).error &&
  SS.guestState({ loc: 'FN31pr', [k]: String(lo - 0.5) }, 144).error === label + ' must be between ' + lo + ' and ' + hi + '.' && !!SS.guestState({ loc: 'FN31pr', [k]: String(hi + 0.5) }, 144).error));
check('form: spaces count as empty and numbers may carry spaces', !SS.guestState({ loc: 'FN31pr', gain: '   ', pw: ' 50 ' }, 144).error && SS.guestState({ loc: 'FN31pr', pw: ' 50 ' }, 144).S.ants[144].pw === 50);
check('form: zero is a value, not an empty field', SS.guestState({ loc: 'FN31pr', nf: '0', gain: '0' }, 144).S.ants[144].nf === 0 && SS.guestState({ loc: 'FN31pr', gain: '0' }, 144).S.ants[144].gain === 0);
const f = SS.formFromSaved(raw, 144);
check('form start: from a saved station, as text', f.loc === M.latLonToLoc(41.7, -72.7) && f.minEl === '3' && f.gain === '12' && f.pw === '100' && f.beam === '40' && f.nf === undefined && f.rxLoss === undefined);
check('form start: nothing saved gives an empty form', JSON.stringify(SS.formFromSaved(null, 144)) === '{}' && JSON.stringify(SS.formFromSaved({ lat: 1 }, 144)) === '{}' && SS.formFromSaved({ lat: 1, lon: 1, horizon: {} }, 144).minEl === '0');

// ---- runs ----
check('runs: first and last index of each run of true', JSON.stringify(SS.runs([false, true, true, false, true, false, false, true])) === '[[1,2],[4,4],[7,7]]' && SS.runs([]).length === 0 && SS.runs([false]).length === 0 &&
  JSON.stringify(SS.runs([true, true])) === '[[0,1]]' && JSON.stringify(SS.runs([true, false, true])) === '[[0,0],[2,2]]');
check('modes: an id gives its mode, anything else JT65A', SS.modeById('cw').id === 'cw' && SS.modeById('q65-60a').name === 'Q65-60A' && SS.modeById('nope').id === 'jt65a' && SS.modeById(undefined).id === 'jt65a');

// ---- the windows ----
const start = Date.UTC(2026, 11, 16, 0, 0), days = 14, A = { S: SS.guestState({ loc: 'FN31pr', minEl: '5', gain: '20', pw: '100', nf: '0.4' }, 144).S }, B = { S: O };
const res = SS.find(A, B, { start, days, mode: 'jt65a' });
// the same thing by hand: both stations through the model on their own
const run = S => M.analyze({ start, days, stepMin: 5, me: AS.meFor(S, S.lat, S.lon, S.horizon), dx: null, freq: S.freq, sunKeep: S.sunKeep });
const sa = run(A.S), sb = run(B.S), both = sa.map((s, i) => s.state === 3 && sb[i].state === 3);
const byHand = SS.runs(both).filter(([i, j]) => j - i + 1 >= 6);
check('windows: the number of windows is the runs of mutual moments of at least 30 minutes', res.count === byHand.length && res.count > 5, res.count + ' vs ' + byHand.length);
check('windows: at most 8 are listed, best first', res.windows.length === SS.MAX_WINDOWS && res.windows.every((w, i) => i === 0 || w.excess >= res.windows[i - 1].excess));
check('windows: the best one is 0 dB worse than the best of all', res.windows[0].excess === 0 && res.windows.every(w => w.excess >= 0) && res.windows[1].excess > 0);
const inList = res.windows.every(w => byHand.some(([i, j]) => sa[i].t === w.t0 && sa[j].t + 300000 === w.t1));
check('windows: each listed window is exactly one of those runs, from its first moment to the end of its last', inList);
check('windows: every moment of every listed window is usable at both stations, the moments either side are not', res.windows.every(w => {
  const i = sa.findIndex(s => s.t === w.t0), j = sa.findIndex(s => s.t === w.t1 - 300000);
  return both.slice(i, j + 1).every(Boolean) && !both[i - 1] && !both[j + 1];
}));
check('windows: the best moment lies inside its window and the elevations are the two stations\' at that moment', res.windows.every(w => {
  const k = sa.findIndex(s => s.t === w.peakT); return k >= 0 && w.peakT >= w.t0 && w.peakT < w.t1 && w.aEl === sa[k].el && w.bEl === sb[k].el && w.grade === sa[k].grade;
}));
// the ranking number, rebuilt from the loss model: the mean of the two ends, at the moment the window says is best
const va = sa.map((s, i) => Object.assign({}, s, { dxEl: sb[i].el, mutual: both[i], loss: s.loss + sb[i].loss })), vb = sb.map((s, i) => Object.assign({}, s, { dxEl: sa[i].el, mutual: both[i], loss: s.loss + sa[i].loss }));
const oa = SL.options(A.S, A.S.ants[144], B.S), ob = SL.options(B.S, B.S.ants[144], A.S), total = i => (SL.parts(va[i], oa).total + SL.parts(vb[i], ob).total) / 2;
const k0 = sa.findIndex(s => s.t === res.windows[0].peakT), k1 = sa.findIndex(s => s.t === res.windows[1].peakT);
check('ranking: the gap between windows is the difference of the two ends\' average loss at their best moments', near(res.windows[1].excess, total(k1) - total(k0), 1e-9) && near(res.best, total(k0), 1e-9));
check('ranking: the best moment of a window is the one with the least loss in it', res.windows.every(w => {
  const i = sa.findIndex(s => s.t === w.t0), j = sa.findIndex(s => s.t === w.t1 - 300000), k = sa.findIndex(s => s.t === w.peakT);
  return sa.slice(i, j + 1).every((_, x) => total(i + x) >= total(k) - 1e-12);
}));
// the link margins at that moment come from the planner's own link budget, each end hearing the other
const w0 = res.windows[0], mode = SS.modeById('jt65a');
const hear = (X, Y, x) => LC.budget({ S: X.S, dx: { lat: Y.S.lat, lon: Y.S.lon }, iono: null }, x[k0], X.S.ants[144], { partner: 'custom', pGain: Y.S.ants[144].gain, pPw: Y.S.ants[144].pw }, mode).mIn;
check('margins: you hear them and they hear you, from the link budget at the best moment', near(w0.margin.a, hear(A, B, sa)) && near(w0.margin.b, hear(B, A, sb)) && Number.isFinite(w0.margin.a) && Number.isFinite(w0.margin.b));
check('margins: a different mode changes them by its threshold', (() => { const cw = SS.find(A, B, { start, days: 3, mode: 'cw' }), j = SS.find(A, B, { start, days: 3, mode: 'jt65a' }); return Math.abs(cw.windows[0].margin.a - j.windows[0].margin.a) > 1; })());
const bare = { S: SS.guestState({ loc: 'FN31pr', minEl: '5' }, 144).S };
check('margins: no gain and power at your end means no link figures (the windows still come)', (() => { const r = SS.find(bare, B, { start, days: 7, mode: 'jt65a' }); return r.windows.length > 0 && r.windows.every(w => w.margin.a === null && w.margin.b === null); })());
const noAnt = SS.find(A, { S: SS.ownerState(Share.publicView(owner, { label: '', bands: [432], updatedAt: 'x' }), 432) }, { start, days: 7, mode: 'jt65a' });
check('margins: no antenna figures at their end means none either', noAnt.windows.length > 0 && noAnt.windows.every(w => w.margin.a === null));

// ---- obstructions and the Sun change the windows; far apart or blocked stations have none ----
const walled = { S: SS.guestState({ loc: 'FN31pr', gain: '20', pw: '100' }, 144).S };
walled.S.horizon = { bin: 5, el: new Array(72).fill(74) };      // obstructions at 74 degrees all round: only the highest passes of the Moon are left
const few = SS.find(walled, B, { start, days: 14, mode: 'jt65a' }), allRuns = SS.runs(run(walled.S).map((s, i) => s.state === 3 && sb[i].state === 3));
check('obstructions: a high obstruction leaves fewer windows, and runs under 30 minutes are dropped', few.count < res.count && allRuns.some(([i, j]) => j - i + 1 < 6) && few.count === allRuns.filter(([i, j]) => j - i + 1 >= 6).length);
const blocked = { S: SS.guestState({ loc: 'FN31pr', minEl: '60' }, 144).S };
blocked.S.horizon = { bin: 5, el: new Array(72).fill(90) };
const none = SS.find(blocked, B, { start, days: 7, mode: 'jt65a' });
check('no windows: a station behind a wall all round has none, and says so with an empty list', none.count === 0 && none.windows.length === 0 && none.best === null);
check('same place: two stations in one spot have the windows of one station', (() => {
  const same = SS.find({ S: ownerCopy() }, B, { start, days, mode: 'jt65a' }), solo = SS.runs(run(B.S).map(s => s.state === 3)).filter(([i, j]) => j - i + 1 >= 6);
  return same.count === solo.length && same.count > 2;
})());
function ownerCopy() { return SS.ownerState(view, 144); }
check('constants: 5-minute steps, 30-minute windows, 8 listed, 7/14/30 days', SS.STEP_MIN === 5 && SS.MIN_WINDOW_MIN === 30 && SS.MAX_WINDOWS === 8 && SS.DAYS.join() === '7,14,30');

if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All shared sked tests passed');

// ---- on the planner's home page ----
{
  const S = { stations: [{ name: 'A', lat: 1, lon: 2 }], dxSel: -1 }, view = { label: 'm7nhd', lat: 51.5, lon: -0.1, horizon: { bin: 5, el: new Array(72).fill(0) } };
  SS.addShared(S, view, 'c1');
  check('addShared: adds the station, selected, with its view and code', S.stations.length === 2 && S.dxSel === 1 && S.stations[1].name === 'M7NHD' && S.stations[1].src === 'shared' && S.stations[1].code === 'c1' && S.stations[1].view === view);
  const again = Object.assign({}, view, { label: 'new' });
  SS.addShared(S, again, 'c1');
  check('addShared: the same link again replaces that entry and selects it', S.stations.length === 2 && S.stations[1].name === 'NEW' && S.dxSel === 1);
  S.dxSel = 0; SS.addShared(S, { lat: 1, lon: 1 }, 'c2');
  check('addShared: another link is another entry; no label is called SHARED', S.stations.length === 3 && S.dxSel === 2 && S.stations[2].name === 'SHARED');
}
{
  const start = Date.UTC(2026, 11, 15), o = { start, days: 3, stepMin: 10, freq: 144, sunKeep: 10 };
  const me = AS.fromSaved({ lat: 51.5, lon: -0.1, horizon: M.makeHorizon(5, 0) }); AS.setBand(me, 144, Link.sunKeepDefault);
  const mine = M.analyze({ start, days: 3, stepMin: 10, me: AS.meFor(me, me.lat, me.lon, me.horizon), dx: null, freq: 144, sunKeep: 10 });
  const open = { ants: {}, lat: 40, lon: -100, horizon: M.makeHorizon(5, 0), margin: 1, minEl: 0, maxLoss: 0, season: 'auto' };
  const walled = Object.assign({}, open, { horizon: M.makeHorizon(5, 89) });
  const a = SS.withPartner(mine, open, o), b = SS.withPartner(mine, walled, o);
  check('withPartner: same number of samples, with the partner\'s elevation', a.length === mine.length && a.every(s => Number.isFinite(s.dxEl)));
  check('withPartner: mutual only when both are usable', a.every((s, i) => s.mutual === (mine[i].state === 3 && s.dxEl >= 0 && a[i].mutual)) && a.some(s => s.mutual));
  check('withPartner: a partner whose obstructions block the whole sky is never mutual', b.every(s => !s.mutual));
}
