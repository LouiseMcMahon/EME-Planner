/* Wording, colours and sky positions for the planner page, with no page in them (no document, no window, no canvas).
 * app.js reads the page and the saved settings, calls these, and puts what comes back on the screen. */
(function (root) {
  'use strict';
  // Browser: the other scripts have already put themselves on the global object. Node: load them.
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const A = ((n, f) => root[n] || require(f))('Astro', './astro.js'), M = ((n, f) => root[n] || require(f))('Model', './model.js');
  // Stryker disable next-line StringLiteral: as above
  const SkyFeatures = ((n, f) => root[n] || require(f))('SkyFeatures', './skyfeatures.js');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const COL = { good: '#3ddc84', ok: '#f0b232', poor: '#ef5b5b', block: '#5b4a45', sunblk: '#9b6bff', sun: '#ffd34d', dx: '#4aa8ff' };
  const GRADE_COL = [COL.good, COL.ok, COL.poor], GRADE_TXT = ['good', 'ok', 'poor'];
  const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

  const pad = n => String(n).padStart(2, '0');
  const fmtDur = ms => { const m = Math.round(ms / 60000); return Math.floor(m / 60) + 'h' + pad(m % 60); };
  const fmtHz = x => (x >= 0 ? '+' : '−') + Math.abs(Math.round(x)) + ' Hz';
  const azName = az => COMPASS[Math.round(az / 22.5) % 16];
  const fmtBeam = b => (b >= 2 ? Math.round(b) : b.toFixed(2)) + '°';
  const signed = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
  const marginClass = m => (m >= 3 ? 'good' : m >= 0 ? 'ok' : 'poor');

  // r = sky temperature relative to the cold sky; 1x is blue, 30x or more is red.
  function heatColor(r) {
    const v = clamp(Math.log(r) / Math.log(30), 0, 1);
    return 'hsl(' + Math.round(225 - 225 * v) + ',65%,' + Math.round(17 + 15 * v) + '%)';
  }
  // The timeline colour of one sample: its grade when usable, else why not (null when the Moon is down).
  const stateColor = s => (s.state === 3 ? GRADE_COL[s.grade] : s.state === 2 ? COL.sunblk : s.state === 1 ? COL.block : null);

  // What the DX station adds to the verdict: mutual, or cannot see the Moon (nothing without a station).
  function dxNote(s, d, settings) {
    if (d && s.mutual) return ' · mutual with ' + d.name;
    return d && s.state === 3 && s.dxEl < settings.dxMinEl ? ' · ' + d.name + ' cannot see it' : '';
  }

  // The line under "Now": class and words for the Moon at this moment. s is a Model.analyze sample, d the DX station or null.
  function nowVerdict(s, d, settings) {
    let cls = 's0', msg;
    if (s.state === 0) msg = 'Moon is below your true horizon';
    else if (s.state === 1) { cls = 's1'; msg = 'Moon is up but blocked — ' + s.el.toFixed(1) + '° vs ' + s.ceiling.toFixed(1) + '° needed'; }
    else if (s.state === 2) { cls = 's2'; msg = 'Clear of obstructions, but the Sun is only ' + s.sep.toFixed(0) + '° away (keep-out ' + settings.sunKeep + '°)'; }
    else {
      cls = 's3g' + s.grade;
      msg = 'Usable — sky noise ' + GRADE_TXT[s.grade] + ' (' + s.ratio.toFixed(1) + '× cold sky)'
        + (s.loss > 0 ? ' · through ' + (s.ty === 2 ? 'evergreen' : 'deciduous') + ' foliage, about ' + s.loss.toFixed(1) + ' dB extra loss' : '');
    }
    return { cls, msg: msg + dxNote(s, d, settings) };
  }

  // Named things in the sky above lat at local sidereal angle lst: catalogue features, the three brightest and three coldest patches of the map.
  const horiz = (eq, lat, lst) => A.eqToHoriz(eq.ra, eq.dec, lat, lst);
  function patch(c, i, hot, lat, lst) {
    const p = horiz(A.galToEq(c.l, c.b), lat, lst);
    // Stryker disable next-line EqualityOperator: an elevation of exactly 0.0 cannot come out of the coordinate conversion
    if (p.el < 0) return null;
    if (hot) return { f: { name: 'Bright patch ' + (i + 1) + ' (' + Math.round(c.t) + ' K at 408 MHz)', short: 'bright ' + (i + 1), note: '', inMap: true, kind: 'hot' }, az: p.az, el: p.el, cold: false };
    return { f: { name: 'Cold patch ' + (i + 1) + ' (' + Math.round(c.t) + ' K at 408 MHz)', short: 'cold ' + (i + 1),
      note: 'One of the three coldest patches in the map (galactic l ' + c.l.toFixed(0) + '°, b ' + c.b.toFixed(0) + '°). Unnamed; found from the data.', inMap: true }, az: p.az, el: p.el, cold: true };
  }
  function featurePositions(lat, lst) {
    const out = [];
    for (const f of SkyFeatures.list) {
      if (f.id === 'sgra') continue;                                  // already marked on the chart as "Gal. centre"
      const p = horiz(f.l !== undefined ? A.galToEq(f.l, f.b) : { ra: f.ra, dec: f.dec }, lat, lst); // Stryker disable next-line EqualityOperator: as above
      if (p.el >= 0) out.push({ f, az: p.az, el: p.el, cold: false });
    }
    M.hotSpots(3, 14, 8).forEach((c, i) => { if (c.l > 20 && c.l < 40 && c.b > 12) return; const p = patch(c, i, true, lat, lst); if (p) out.push(p); });
    M.coldSpots(3, 25).forEach((c, i) => { const p = patch(c, i, false, lat, lst); if (p) out.push(p); });
    return out;
  }
  // The feature within 4 degrees of the pointer, as the text appended to the pointer read-out ('' when none).
  function featureHint(positions, az, el) {
    let best = null, bd = 4;
    for (const p of positions) { const d = Math.hypot((p.az - az) * Math.cos(el * Math.PI / 180), p.el - el); if (d < bd) { bd = d; best = p; } }
    return best ? '  ·  ' + best.f.name + (best.f.kind === 'hot' && !best.f.inMap ? ' (not in map data)' : '') : '';
  }

  const api = { COMPASS, patch, COL, GRADE_COL, GRADE_TXT, pad, fmtDur, fmtHz, azName, fmtBeam, signed, marginClass, heatColor, stateColor, nowVerdict, featurePositions, featureHint };
  // Stryker disable next-line all: module wrapper (Node exports, browser global); both ends are exercised by the tests and the E2E suite
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PlanView = api;
})(globalThis);
