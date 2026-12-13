/* The link-budget card's wording: turns the numbers from LinkCalc into the HTML shown under "Link budget". Logic only (strings in, strings out);
 * js/app.js reads the page, calls render() and writes the result. */
(function (root) {
  'use strict';
  const dep = (name, file) => root[name] || require(file);
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const Link = dep('Link', './link.js'), PV = dep('PlanView', './planview.js'), LC = dep('LinkCalc', './linkcalc.js'), SR = dep('ShowRules', './showrules.js');
  const { signed: f2, marginClass: cls } = PV;
  // Stryker disable next-line StringLiteral: as above
  const { chip, grade3, when, watts, polChip, groundChip, wxChip, ptChip, fadeChip, atmChip, beamChip, spreadChip, noiseChip } = dep('LinkChips', './linkchips.js');
  const FARADAY_OFFER = '<div class="hint"><button id="faraBtn" type="button">Estimate Faraday rotation (prototype)</button> Fetches NOAA’s public global '
    + 'ionosphere maps through your own backend; nothing about you or your location is sent.</div>';
  const FARADAY_NOTE = '</div><div class="hint">Prototype, not checked against measurements: thin-shell approximation with NOAA GloTEC and WMM2025. Rotation scales as '
    + '1/frequency², so it is 9 times smaller at 432 than at 144 MHz and about 1/80 of 144 MHz at 1296. Circular polarisation or a steerable feed avoids the loss. '
    + '<a href="data.html#faraday">How this works</a>.</div>';
  const NOT_USABLE = (cur) => '<div class="hint">The Moon is not usable from your site at this moment (' + (cur.el < 0 ? 'below the horizon' : 'blocked, or too close to the Sun')
    + '). The figures below are for the Moon’s position at this time.</div>';

  // The three Faraday chips for one estimate (fr from LinkCalc.faradayRate, r its rotation result).
  function faradayChips(fr, r) {
    const { rate, turns, mins } = fr;
    return '<div class="stats">'
      + chip('Faraday rotation (prototype)', Math.round(r.deg) + '°', when(turns >= 1, turns.toFixed(1) + ' turns · ') + 'one way; your own echo is twice that. '
        + (r.real ? 'From the latest NOAA map.' : 'Estimated from the same time of day in the last 24 h (persistence), not a forecast.'), grade3(Math.abs(r.deg), 15, 90))
      + chip('Rotation rate', rate === null ? '—' : (rate >= 0 ? '+' : '−') + Math.abs(rate).toFixed(0) + '°/h',
        mins ? 'a fixed linear antenna drifts 45° (3 dB) in about ' + (mins >= 120 ? (mins / 60).toFixed(1) + ' h' : mins + ' min') : 'slow')
      + chip('Ionosphere on the ray', r.vTecu.toFixed(0) + ' TECU', 'vertical; ' + r.slantTecu.toFixed(0) + ' slant at ' + r.pierceLat.toFixed(0)
        + '° lat; field along ray ' + r.bparUT.toFixed(0) + ' µT') + FARADAY_NOTE;
  }
  // Faraday rotation: { html, needIono } where needIono asks the page to fetch the maps.
  function faraday(ctx, cur, ionMsg) {
    if (!ctx.S.faraday) return { html: SR.faradayShown(ctx.S) ? FARADAY_OFFER : '', needIono: false };
    if (!ctx.iono) return { html: '<div class="hint">' + (ionMsg || 'Loading ionosphere maps…') + '</div>', needIono: true };
    const fr = LC.faradayRate(ctx, cur), r = fr && fr.r;
    if (!r) return { html: '<div class="hint">Faraday rotation: the Moon is too low for an estimate.</div>', needIono: false };
    return { needIono: false, html: faradayChips(fr, r) };
  }

  // The three headline chips and the sentence that sums them up.
  function headline(b, bw) {
    const { echoM, mIn, mOut, echo, pp, pg, pTs } = b;
    return chip('Your echo', f2(echoM) + ' dB', 'SNR ' + echo.toFixed(1) + ' dB in ' + bw + ' Hz; ' + (echoM >= 0 ? 'you can hear yourself' : 'you cannot hear your own echo'), cls(echoM))
      + chip('You hear partner', f2(mIn) + ' dB', 'partner ' + pp + ' W into ' + pg + ' dBi', cls(mIn))
      + chip('Partner hears you', f2(mOut) + ' dB', 'assuming their Ts is ' + pTs + ' K', cls(mOut));
  }
  function verdict(q, mode) {
    const text = { both: 'QSO looks possible with this partner (' + mode.name + ').', hearThem: 'One-way only: you can hear them but they would not hear you.',
      theyHearYou: 'One-way only: they would hear you but you could not hear them.' }[q] || 'Not possible with this partner in ' + mode.name + ' at this moment.';
    return '<div class="verdict ' + (q === 'both' ? 's3g0' : q === 'neither' ? 's3g2' : 's3g1') + '">' + text + '</div>';
  }
  function notes(S, lk, mode, bw) {
    const adv = Link.Q65_ADVICE[S.freq], advMode = adv && Link.MODES.find(m => m.id === adv);
    return '<div class="hint">Margins are dB above the threshold (' + mode.snr.toFixed(1) + ' dB in ' + bw + ' Hz'
      + when(mode.wsjt, ', which is WSJT-X’s ' + mode.thr2500 + ' dB in 2500 Hz for a 50% chance of decoding one transmission') + '). '
      + (advMode ? 'The WSJT-X guide suggests ' + advMode.name + ' on this band' + when(lk.mode === adv, ' (selected)') + '. ' : '')
      + 'Included: gas absorption above 1 GHz, rain and cloud if you enter them, echo spreading and the part of the echo a narrow beam misses (Moon model from '
      + 'Hagfors’ radar data), polarisation for fixed linear antennas, ground reflection if you set it up, and pointing error. Not included: message averaging, '
      + 'Sun noise, and the partner’s own ground, weather and pointing. Treat a margin under about 3 dB as marginal. <a href="data.html#link">Data &amp; sources</a>.</div>';
  }
  // The other bands you have antennas for, with your echo margin on each.
  function bandTable(ctx, cur, mode) {
    const rows = LC.bandRows(ctx, cur, mode).map(r => '<tr><td>' + r.f + ' MHz</td><td>' + r.gain + ' dBi</td><td>' + r.pw + ' W</td><td>' + Math.round(r.ts)
      + ' K</td><td style="color:var(--' + (r.margin >= 3 ? 'good' : r.margin >= 0 ? 'ok' : 'poor') + ')">' + (r.margin >= 0 ? '+' : '−')
      + Math.abs(r.margin).toFixed(1) + ' dB</td></tr>');
    return rows.length > 1 ? '<table style="margin-top:8px"><tr><th>Band</th><th>Gain</th><th>Power</th><th>Sys noise</th><th>Your echo margin</th></tr>' + rows.join('') + '</table>' : '';
  }
  const NO_ANTENNA = freq => '<div class="hint">Enter your antenna gain and transmit power for <b>' + freq + ' MHz</b> in &ldquo;My antenna &amp; radio&rdquo;, or press '
    + '&ldquo;Fill with the Handbook&rsquo;s typical station&rdquo;. Nothing is calculated until you do, because no default would be your station.</div>';

  // The chips between the headline three and the path loss: polarisation, ground, weather, pointing, atmosphere, beam, spread, fading.
  function extras(ctx, cur, a, b, mode) {
    const ex = b.ex, bw = mode.bw;
    return polChip(b, ctx.dx) + groundChip(ctx.S, a, cur, ex) + wxChip(ex) + ptChip(ex, a) + atmChip(b.aMe, cur) + beamChip(b.ec) + spreadChip(b.ec, mode, bw) + fadeChip(b, mode);
  }
  /* The whole card. ctx = { S, dx, iono } as LinkCalc takes it; a = this band's antenna; lk = link settings; mode = the chosen mode. Returns { html, needIono }. */
  function render(ctx, cur, a, lk, mode, ionMsg) {
    const S = ctx.S, bg = LC.budget(ctx, cur, a, lk, mode), bw = mode.bw, far = faraday(ctx, cur, ionMsg);
    const html = when(cur.state !== 3, NOT_USABLE(cur)) + '<div class="stats">' + headline(bg, bw) + extras(ctx, cur, a, bg, mode)
      + chip('Path loss now', bg.L.toFixed(1) + ' dB', 'isotropic, at ' + Math.round(cur.d).toLocaleString() + ' km') + noiseChip(S, cur, bg, bg.ex)
      + chip('To copy you need', bg.need.toFixed(1) + ' dBW EIRP', '= ' + watts(bg.needW) + ' into ' + bg.pg + ' dBi') + '</div>'
      + verdict(LC.qso(bg.mIn, bg.mOut), mode) + far.html + notes(S, lk, mode, bw) + bandTable(ctx, cur, mode);
    return { html, needIono: far.needIono };
  }
  // Everything the card shows, or the prompt to enter an antenna first.
  function card(ctx, cur, a, lk, mode, ionMsg) {
    if (!LC.antOk(a)) return { html: NO_ANTENNA(ctx.S.freq), needIono: false };
    return render(ctx, cur, a, lk, mode, ionMsg);
  }

  const api = { faraday, verdict, notes, bandTable, headline, notUsable: NOT_USABLE, card };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LinkView = api;
})(globalThis);   // globalThis is window in a browser
