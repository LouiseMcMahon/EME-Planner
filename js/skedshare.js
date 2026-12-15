/* The shared sked page, with no page in it: given the station someone shared (a public view from the backend, see server/share.js) and the visitor's own
 * station (their saved planner settings, or what they typed), it finds when both can use the Moon, ranks those windows and words the answer.
 * js/sked-page.js reads the fields and draws what comes back (wording and tables: js/skedview.js); js/share-page.js is the owner's side (the link and what it shows).
 *
 * How a window is found: each station is run through the planner's own model (Model.analyze: Moon above that station's obstructions plus margin, Sun outside its
 * keep-out, foliage loss allowed). A moment is "mutual" when both are usable. A window is a run of mutual moments of at least MIN_WINDOW_MIN minutes.
 * How windows are ranked: at every mutual moment the extra loss the planner models (SkedLoss: path loss, foliage, atmosphere, receiver noise, polarisation offset)
 * is worked out from each end and averaged; a window is as good as its best moment, and the list is ordered by how many dB that is worse than the best of all. */
(function (root) {
  'use strict';
  const dep = (name, file) => root[name] || require(file);
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const M = dep('Model', './model.js'), AS = dep('AppState', './appstate.js'), Link = dep('Link', './link.js'), SL = dep('SkedLoss', './skedloss.js');
  // Stryker disable next-line StringLiteral: as above
  const LC = dep('LinkCalc', './linkcalc.js'), Modes = dep('WsjtModes', './wsjtmodes.js');

  // Ours: the Moon is sampled every STEP_MIN minutes; a window shorter than MIN_WINDOW_MIN is not offered (a sked needs a few transmit and receive periods);
  // at most MAX_WINDOWS are listed, best first.
  const STEP_MIN = 5, MIN_WINDOW_MIN = 30, MAX_WINDOWS = 8, DAYS = [7, 14, 30];
  const finite = Number.isFinite;

  // The shared station at one band, as the planner's settings. view = the public view (server/share.js).
  function ownerState(view, freq) {
    const S = AS.fromSaved({ lat: view.lat, lon: view.lon, horizon: view.horizon, margin: view.margin, minEl: view.minEl, maxLoss: view.maxLoss, season: view.season,
      lossTable: view.lossTable, ants: view.ants });
    AS.setBand(S, freq, Link.sunKeepDefault);
    return S;
  }
  // The visitor's saved planner settings (the raw saved object) at one band, or null when they hold no station.
  function savedState(raw, freq) {
    if (!raw || typeof raw !== 'object' || !finite(raw.lat) || !finite(raw.lon) || !raw.horizon) return null;
    const S = AS.fromSaved(raw);
    AS.setBand(S, freq, Link.sunKeepDefault);
    return S;
  }

  // What the visitor can type: [key, label, lowest, highest]. Blank is fine for all of them except the location.
  const FIELDS = [['minEl', 'Lowest usable elevation (°)', 0, 60], ['gain', 'Antenna gain (dBi)', -10, 80], ['pw', 'Transmit power (W)', 0, 100000], ['txLoss', 'Transmit feed loss (dB)', 0, 30],
    ['rxLoss', 'Receive feed loss (dB)', 0, 30], ['nf', 'Receiver noise figure (dB)', 0, 20], ['beam', 'Beamwidth (°)', 0, 90]];
  const NOT_NUMBER = n => 'Enter a number for ' + n + ', or leave it empty.', OUT = (n, lo, hi) => n + ' must be between ' + lo + ' and ' + hi + '.';
  // The visitor's station from the form (values as typed): { S } or { error }. The obstructions are one number, the lowest elevation they can work.
  function guestState(form, freq) {
    const p = M.parseLocation(form.loc || '');
    if (!p) return { error: 'Enter your locator (like IO82xj) or latitude, longitude.' };
    const v = {};
    for (const [key, label, lo, hi] of FIELDS) {
      const text = String(form[key] === undefined ? '' : form[key]).trim();
      if (text === '') continue;
      const x = Number(text);
      if (!finite(x)) return { error: NOT_NUMBER(label) };
      if (x < lo || x > hi) return { error: OUT(label, lo, hi) };
      v[key] = x;
    }
    const ant = Object.assign({}, v); delete ant.minEl;
    const S = AS.fromSaved({ lat: p.lat, lon: p.lon, minEl: v.minEl || 0, ants: { [freq]: ant } });
    AS.setBand(S, freq, Link.sunKeepDefault);
    return { S };
  }
  // The form's starting values from a saved planner state (or nothing): every value a string.
  function formFromSaved(raw, freq) {
    if (!savedState(raw, freq)) return {};
    const a = (raw.ants && raw.ants[freq]) || {}, out = { loc: M.latLonToLoc(raw.lat, raw.lon), minEl: String(raw.minEl || 0) };
    for (const [key] of FIELDS) if (key !== 'minEl' && finite(a[key])) out[key] = String(a[key]);
    return out;
  }

  const run = (S, start, days) => M.analyze({ start, days, stepMin: STEP_MIN, me: AS.meFor(S, S.lat, S.lon, S.horizon), dx: null, freq: S.freq, sunKeep: S.sunKeep });
  // A station's samples as seen from the other: it knows the other's elevation, and which moments are mutual.
  const facing = (own, other, flags) => own.map((s, i) => Object.assign({}, s, { dxEl: other[i].el, mutual: flags[i], loss: s.loss + other[i].loss }));
  // The run of mutual moments: [first, last] index pairs.
  function runs(flags) {
    const out = [];
    for (let i = 0; i < flags.length; i++) {
      if (!flags[i]) continue;
      let j = i; while (j + 1 < flags.length && flags[j + 1]) j++;
      out.push([i, j]); i = j;
    }
    return out;
  }
  // On the planner's home page: the shared station as an entry in the DX list. It keeps the public view, so the planner can use its obstructions.
  // Opening the same link again replaces that entry (the sharer may have changed their settings) and selects it.
  function addShared(S, view, code) {
    const st = { name: String(view.label || 'SHARED').toUpperCase().slice(0, 79), lat: view.lat, lon: view.lon, src: 'shared', code, view };
    const i = S.stations.findIndex(x => x.src === 'shared' && x.code === code);
    if (i >= 0) S.stations[i] = st; else S.stations.push(st);
    S.dxSel = i >= 0 ? i : S.stations.length - 1;
  }
  // The planner's samples (mine, from Model.analyze) with the shared station's own view of the Moon added: its elevation, its foliage loss, and a moment is
  // mutual only when the Moon is usable from both places, through their obstructions and mine. o = { start, days, stepMin, freq, sunKeep }.
  function withPartner(mine, view, o) {
    const B = ownerState(view, o.freq);
    const sb = M.analyze({ start: o.start, days: o.days, stepMin: o.stepMin, me: AS.meFor(B, B.lat, B.lon, B.horizon), dx: null, freq: o.freq, sunKeep: o.sunKeep });
    return facing(mine, sb, mine.map((s, i) => s.state === 3 && sb[i].state === 3));
  }
  const modeById = id => Modes.MODES.find(m => m.id === id) || Modes.JT65A;

  // How well each end can hear the other at the window's best moment, in dB above the mode's threshold (null when someone has no gain and power entered).
  function margins(A, B, a, b, i, mode) {
    const ok = LC.antOk(A.S.ants[A.S.freq]) && LC.antOk(B.S.ants[B.S.freq]);
    if (!ok) return { a: null, b: null };
    const heard = (X, Y, x) => LC.budget({ S: X.S, dx: { lat: Y.S.lat, lon: Y.S.lon }, iono: null }, x[i], X.S.ants[X.S.freq],
      { partner: 'custom', pGain: Y.S.ants[Y.S.freq].gain, pPw: Y.S.ants[Y.S.freq].pw }, mode).mIn;
    return { a: heard(A, B, a), b: heard(B, A, b) };
  }

  // The windows when both stations can use the Moon, best first. A = the visitor ({ S }), B = the sharer ({ S }), both at the same band.
  // o = { start (ms), days, mode (an id from WsjtModes) }. Returns { windows, count, best } (best = the dB total of the best moment of all).
  function find(A, B, o) {
    const sa = run(A.S, o.start, o.days), sb = run(B.S, o.start, o.days), mode = modeById(o.mode);
    const flags = sa.map((s, i) => s.state === 3 && sb[i].state === 3), va = facing(sa, sb, flags), vb = facing(sb, sa, flags);
    const oa = SL.options(A.S, A.S.ants[A.S.freq], B.S), ob = SL.options(B.S, B.S.ants[B.S.freq], A.S);
    const total = i => (SL.parts(va[i], oa).total + SL.parts(vb[i], ob).total) / 2;
    const found = runs(flags).filter(([i, j]) => (j - i + 1) * STEP_MIN >= MIN_WINDOW_MIN).map(([i, j]) => {
      let k = i, t = total(i);
      for (let x = i + 1; x <= j; x++) { const y = total(x); if (y < t) { t = y; k = x; } }
      return { i, j, k, total: t };
    });
    const best = found.length ? Math.min(...found.map(w => w.total)) : null;
    const windows = found.sort((x, y) => x.total - y.total || x.i - y.i).slice(0, MAX_WINDOWS).map(w => ({
      t0: sa[w.i].t, t1: sa[w.j].t + STEP_MIN * 60000, peakT: sa[w.k].t, excess: w.total - best, aEl: sa[w.k].el, bEl: sb[w.k].el, grade: sa[w.k].grade,
      margin: margins(A, B, sa, sb, w.k, mode) }));
    return { windows, count: found.length, best };
  }

  const api = { STEP_MIN, MIN_WINDOW_MIN, MAX_WINDOWS, DAYS, FIELDS, ownerState, savedState, guestState, formFromSaved, find, runs, modeById, addShared, withPartner };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SkedShare = api;
})(globalThis);   // globalThis is window in a browser
