/* Wording and tables for the planner page (windows table, "Now" card, legends, antenna hint, site comparison, QRZ lookup messages). Logic only:
 * plain values in, HTML or text out. js/app.js reads the page, calls these, and puts the result on the screen. */
(function (root) {
  'use strict';
  const dep = (name, file) => root[name] || require(file);
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const Link = dep('Link', './link.js'), M = dep('Model', './model.js'), PV = dep('PlanView', './planview.js'), A = dep('Astro', './astro.js'),
    // Stryker disable next-line StringLiteral: as above
    SL = dep('SkedLoss', './skedloss.js');
  const { COL, GRADE_TXT, fmtDur, fmtHz, azName, heatColor } = PV;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const chip = g => '<span class="chip g' + g + '">' + GRADE_TXT[g] + '</span>';

  const TABLE_HEAD = (tz, mutual) => '<thead><tr><th>Date</th><th>' + tz + ' start</th><th>End</th><th>Length</th><th>Peak el / az</th>' + (mutual ? '<th>DX peak el</th>' : '')
    + '<th>Sky temp</th><th>Noise</th><th>Foliage loss</th><th>Sun sep (min)</th><th>Doppler start → end</th><th>Path loss</th></tr></thead><tbody>';
  const EMPTY = mutual => '<tbody><tr><td class="empty" style="cursor:default">' + (mutual ? 'No mutual windows in this period with the current rules.'
    : 'No usable windows in this period. Check the obstruction profile, minimum elevation and Sun keep-out.') + '</td></tr></tbody>';
  // One window as a table row; f = { fmtT } formats times.
  function windowRow(p, day, mutual, f) {
    return '<tr data-t="' + p.peakT + '"><td>' + day + '</td><td>' + f.fmtT(p.t0) + '</td><td>' + f.fmtT(p.t1) + '</td><td>' + fmtDur(p.dur) + '</td>'
      + '<td>' + p.maxEl.toFixed(0) + '° / ' + Math.round(p.peakAz) + '° ' + azName(p.peakAz) + '</td>' + (mutual ? '<td>' + p.dxPeak.toFixed(0) + '°</td>' : '')
      + '<td>' + Math.round(p.tmin) + '–' + Math.round(p.tmax) + ' K</td><td>' + chip(p.grade) + ' ' + p.ratio.toFixed(1) + '×</td><td>'
      + (p.maxLoss > 0 ? '≤ ' + p.maxLoss.toFixed(1) + ' dB' : '–') + '</td><td>' + p.sepMin.toFixed(0) + '°</td><td>' + fmtHz(p.dop0) + ' → ' + fmtHz(p.dop1)
      + '</td><td>' + (p.plDb >= 0 ? '+' : '') + p.plDb.toFixed(1) + ' dB</td></tr>';
  }
  /* The usable-windows or mutual-windows table. f = { fmtD, fmtT, tzLabel } */
  function windowsTable(list, mutual, f) {
    if (!list.length) return EMPTY(mutual);
    let html = TABLE_HEAD(f.tzLabel, mutual), lastDay = null;
    for (const p of list) {
      const day = f.fmtD(p.t0);
      if (day !== lastDay) { html += '<tr class="daysep"><td colspan="' + (mutual ? 12 : 11) + '">' + day + '</td></tr>'; lastDay = day; }
      html += windowRow(p, day, mutual, f);
    }
    return html + '</tbody>';
  }

  const stat = (k, v, sub) => '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + sub + '</div></div>';
  // The "Now" cards for the Moon at the scrubbed time. s = sample, d = DX station or null, dop = Doppler Hz, illum = fraction lit.
  function nowGrid(s, d, S, dop, illum) {
    const pl = 40 * Math.log10(s.d / 384400);
    return stat('Moon elevation', s.el.toFixed(1) + '°', 'azimuth ' + s.az.toFixed(0) + '° ' + azName(s.az))
      + stat('Obstruction there', s.hz.toFixed(0) + '°', 'needs > ' + s.ceiling.toFixed(1) + '°')
      + stat('Sky temp at Moon', Math.round(s.T) + ' K', s.ratio.toFixed(1) + '× cold sky · l=' + s.l.toFixed(0) + '° b=' + s.b.toFixed(0) + '°')
      + stat('Sun separation', s.sep.toFixed(0) + '°', 'Sun el ' + s.sunEl.toFixed(0) + '°') + stat('Doppler (2-way)', fmtHz(dop), S.freq + ' MHz')
      + stat('Path loss', (pl >= 0 ? '+' : '') + pl.toFixed(1) + ' dB', Math.round(s.d).toLocaleString() + ' km')
      + stat('Declination', s.dec.toFixed(1) + '°', 'illuminated ' + Math.round(illum * 100) + '%')
      + (d ? stat('Moon at ' + esc(d.name), s.dxEl.toFixed(1) + '°', 'az ' + s.dxAz.toFixed(0) + '° · min ' + S.dxMinEl + '°') : '');
  }

  // The hint under the beamwidth box.
  function beamHint(S) {
    const lam = 299.792458 / S.freq;
    return (S.beam > 0 ? 'Sky noise is averaged over a ' + S.beam + '° beam (Gaussian, main beam only). '
      : 'No beam averaging: the sky is sampled at a single point, which overstates peaks for a real antenna. ')
      + 'Rule of thumb: beamwidth ≈ 70 × wavelength / diameter, so a 3 m dish is about ' + Math.round(70 * lam / 3)
      + '° at this band. Use your antenna\'s published figure if you have it.';
  }
  // The note at the top of "Usable-window rules": says the values were set sensibly for you, and which ones you have since changed.
  // D = the planner's defaults (AppState.defaults()). The Sun keep-out follows your band and beamwidth until you type your own (S.sunKeepUser).
  function rulesNote(S, D) {
    const names = [['minEl', 'minimum elevation'], ['margin', 'clearance margin'], ['maxLoss', 'foliage loss limit'], ['season', 'foliage season']];
    const changed = names.filter(([k]) => S[k] !== D[k]).map(r => r[1]).concat(S.sunKeepUser ? ['Sun keep-out'] : []);
    const base = 'Sensible starting values are already set: minimum elevation ' + D.minEl + '°, margin ' + D.margin + '°, Sun keep-out ' + S.sunKeep + '° (it follows your band and beamwidth), foliage limit '
      + D.maxLoss + ' dB, season by date. ';
    return base + (changed.length ? 'You have changed: ' + changed.join(', ') + '.' : 'You can leave them as they are to begin with.');
  }
  // The hint under "My antenna": the published (Handbook or W5LUA) typical station nearest this band.
  function antHint(S, a) {
    const nb = Link.nearestBand(S.freq, Link.BASE), b = Link.BASE[nb];
    const who = b.src === 'w5lua' ? 'from W5LUA’s 2021 EME talk (gain and beam ours, see Data & sources)' : '(see Data & sources)';
    // Stryker disable next-line EqualityOperator: the log of a frequency ratio never lands exactly on 0.1
    return (Math.abs(Math.log(nb / S.freq)) > 0.1 ? 'No published typical station found for ' + S.freq + ' MHz; the nearest is ' : 'Typical station on ')
      + nb + ' MHz ' + who + ': ' + b.ant + ', ' + b.gain + ' dBi, ' + b.hpbw + '°, ' + b.pw + ' W, receiver noise ' + Link.NOISE[nb].tr + ' K.'
      + (a.dish ? ' Gain was set from the dish size (55% efficient, see Data & sources); overwrite it if you know better.' : '');
  }
  // Beamwidth (rule of thumb 70 x wavelength / diameter, up to 90) and gain of a dish of diameter D metres at freq MHz.
  function dishSettings(D, freq) {
    const bw0 = 70 * (299.792458 / freq) / D;
    // Stryker disable next-line EqualityOperator: at exactly 2 degrees both ways of rounding give 2
    return { beam: Math.min(90, bw0 >= 2 ? Math.round(bw0) : +bw0.toFixed(2)), gain: +Link.dishGainDb(D, freq).toFixed(1) };
  }

  // The legends under the timeline and the sky chart.
  const lg = (c, t, hatchy) => '<span><i style="background:' + (hatchy ? 'repeating-linear-gradient(135deg,#2a2220 0 3px,#5b4a45 3px 4px)' : c) + '"></i>' + t + '</span>';
  const legend = {
    timeline: hasDx => lg(COL.good, 'usable · good sky') + lg(COL.ok, 'usable · ok sky') + lg(COL.poor, 'usable · hot sky') + lg(null, 'Moon up but blocked by obstructions', true)
      + lg('#1f6b3a', 'usable through foliage (loss shown)') + lg(COL.sunblk, 'Sun in beam') + (hasDx ? lg(COL.dx, 'DX can see Moon') + SL.legend() : ''),
    sky: () => '<span><i style="background:linear-gradient(90deg,' + heatColor(1) + ',' + heatColor(5) + ',' + heatColor(30) + ')"></i>'
      + 'sky noise vs cold sky (1× → 30×)</span><span><i style="background:#ff7ad9"></i>galactic plane</span><span><i style="background:' + COL.sun + '"></i>Sun</span>'
      + '<span><i style="background:#ff9a3c"></i>your obstructions (dark = solid, green = foliage)</span>' + lg(COL.good, 'Moon track'),
  };

  const siteOptions = S => '<option value="">Working profile (not saved as a site)</option>'
    + (S.sites || []).map(s => '<option value="' + s.id + '">' + esc(s.name) + ' · ' + esc(M.latLonToLoc(s.lat, s.lon)) + '</option>').join('');
  const dxListHtml = S => S.stations.map((st, i) => '<li data-i="' + i + '" class="' + (i === S.dxSel ? 'sel' : '') + '"><span class="nm">' + esc(st.name)
    + '</span><span class="lc">' + esc(M.latLonToLoc(st.lat, st.lon)) + '</span><button class="x" data-del="' + i + '" title="Remove">✕</button></li>').join('')
    || '<li style="cursor:default;color:var(--dim)">No stations yet</li>';
  function obsSummary(S) {
    const hzMax = Math.max(0, ...S.horizon.el), hzAvg = S.horizon.el.reduce((a, b) => a + b, 0) / S.horizon.el.length;
    // Stryker disable next-line ArrayDeclaration: with no sites list the fallback array is searched for an id and finds none, whatever it holds
    const site = S.activeSite && (S.sites || []).find(x => x.id === S.activeSite);
    return (site ? site.name + ': ' : '') + 'highest obstruction ' + hzMax.toFixed(0) + '°, average ' + hzAvg.toFixed(1) + '°';
  }

  // Does this text look like an amateur callsign (so QRZ is worth asking)?
  const looksLikeCall = v => /^[A-Za-z0-9]{1,4}\/?[A-Za-z0-9]{1,8}(\/[A-Za-z0-9]{1,4})?$/.test(v) && /\d/.test(v) && /[A-Za-z]/.test(v) && v.length >= 3;
  // The position QRZ gave (its own lat/lon, else the grid square), or null.
  const qrzPos = q => (q.lat !== null && q.lon !== null ? { lat: q.lat, lon: q.lon } : M.parseLocation(q.grid));
  // The line about a good QRZ answer; a location known only to country, state or zip is flagged as approximate.
  function qrzText(q, pos, approx) {
    return 'QRZ: ' + q.call + (q.name ? ' (' + q.name + ')' : '') + ' · ' + M.latLonToLoc(pos.lat, pos.lon) + (q.geoloc ? ' · location source: ' + q.geoloc : '')
      + (approx ? ' — APPROXIMATE (not the station\'s own position), please check.' : '.') + ' Edit the locator box to override.';
  }
  // A QRZ answer as a position and the line of text about it: { pos, text, cls }, or { pos: null, text, cls } when unusable.
  function qrzResult(r) {
    if (r.status === 503) return { pos: null, text: 'QRZ lookup is not set up on the server (see README). Enter the locator by hand.', cls: '' };
    if (!r.ok) return { pos: null, text: (r.json && r.json.error) || 'QRZ lookup failed', cls: 'err' };
    const pos = qrzPos(r.json);
    if (!pos) return { pos: null, text: 'QRZ returned no usable location. Enter it by hand.', cls: 'err' };
    // Stryker disable next-line StringLiteral: no location source reads as no match whether it is undefined or empty
    const approx = /dxcc|state|zip/i.test(r.json.geoloc || '');
    return { pos, cls: approx ? 'err' : '', text: qrzText(r.json, pos, approx) };
  }
  const dxAddHint = ready => 'Enter a Maidenhead locator (e.g. JO22) or "lat, lon"' + (ready ? ', or a callsign to look up on QRZ.' : '.');

  // The sites-comparison table. out = rows with usable/good/foliage/up/n/longest/mutual; d = DX station or null.
  const compare = {
    row(r, i, ctx) {
      const { key, max, activeSite, count } = ctx;
      return '<tr style="cursor:default"' + (r.id === activeSite ? ' class="activesite"' : '') + '><td>' + (i === 0 && count > 1 ? '🏆' : i + 1) + '</td><td>' + esc(r.name)
        + '</td><td>' + esc(M.latLonToLoc(r.site.lat, r.site.lon)) + '</td><td><b>' + r[key].toFixed(0) + ' h</b></td><td style="min-width:110px"><div class="cmpbar"><i style="width:'
        + Math.round(100 * r[key] / max) + '%"></i></div></td><td>' + r.usable.toFixed(0) + ' h</td><td>' + r.good.toFixed(0) + ' h</td><td>'
        + (r.foliage > 0 ? r.foliage.toFixed(0) + ' h' : '–') + '</td><td>' + (r.up ? Math.round(100 * r.usable / r.up) : 0) + '%</td><td>' + r.n + '</td><td>' + r.longest.toFixed(1)
        + ' h</td><td>' + (r.saved ? '<button data-use="' + r.id + '">Use</button> <button data-del="' + r.id + '">Delete</button>' : '') + '</td></tr>';
    },
    table(out, d, activeSite) {
      const key = d ? 'mutual' : 'usable', max = Math.max(1e-9, ...out.map(r => r[key])), ctx = { key, max, activeSite, count: out.length };
      return '<thead><tr><th>#</th><th>Site</th><th>Locator</th><th>' + (d ? 'Mutual with ' + esc(d.name) : 'Usable') + '</th><th></th><th>Usable</th><th>Good sky</th>'
        + '<th>Through foliage</th><th>Of Moon-up time</th><th>Windows</th><th>Longest</th><th></th></tr></thead><tbody>' + out.map((r, i) => compare.row(r, i, ctx)).join('') + '</tbody>';
    },
    empty: () => '<tbody><tr><td class="empty" style="cursor:default">No sites yet. Set a location and obstruction profile, then use "Save current as site…".</td></tr></tbody>',
    hint: (count, d, days) => (count < 2 ? 'Save more sites (move the phone scan to another spot and choose "New site") to compare them.'
      : 'Ranked by ' + (d ? 'hours both you and ' + d.name + ' can use the Moon' : 'usable Moon hours') + ' over ' + days + ' days.'),
    // Rows to compare: every saved site, plus the unsaved working profile when no site is active.
    rows(S) {
      const list = S.sites.map(s => ({ id: s.id, name: s.name, site: s, saved: true }));
      if (!S.activeSite) list.unshift({ id: '', name: 'Working profile (unsaved)', site: { lat: S.lat, lon: S.lon, horizon: S.horizon }, saved: false });
      return list;
    },
  };

  // The text under the sky chart for the pointer at az, el: horizon there, sky temperature, and any named feature close by (when labels are on).
  function skyReadout(S, az, el, lst, labels) {
    const eq = A.horizToEq(az, el, S.lat, lst), g = A.eqToGal(eq.ra, eq.dec);
    return 'az ' + az.toFixed(0) + '°  el ' + el.toFixed(0) + '°  ·  horizon ' + M.horizonAt(S.horizon, az) + '°  ·  sky ' + Math.round(M.tSky(g.l, g.b, S.freq, S.beam))
      + ' K (' + M.skyRatio(g.l, g.b, S.freq).toFixed(1) + '×)' + (labels ? PV.featureHint(PV.featurePositions(S.lat, lst), az, el) : '');
  }

  const api = { esc, skyReadout, windowsTable, nowGrid, beamHint, rulesNote, antHint, dishSettings, legend, siteOptions, dxListHtml, obsSummary, looksLikeCall, qrzResult,
    dxAddHint, compare };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PageView = api;
})(globalThis);   // globalThis is window in a browser
