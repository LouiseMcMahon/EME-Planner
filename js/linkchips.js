/* The extra chips on the link-budget card (polarisation, ground, weather, pointing, atmosphere, narrow beam, echo spread, fading, system noise):
 * numbers in, HTML text out. Logic only; js/linkview.js assembles them into the card. */
(function (root) {
  'use strict';
  const dep = (name, file) => root[name] || require(file);
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const Link = dep('Link', './link.js'), Prop = dep('Prop', './prop.js'), A = dep('Astro', './astro.js'), PV = dep('PlanView', './planview.js');
  const { fmtBeam, signed: f2 } = PV;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const chip = (k, v, sub, c) => '<div class="stat"><div class="k">' + k + '</div><div class="v" style="' + (c ? 'color:var(--' + c + ')' : '')
    + '">' + v + '</div><div class="s">' + (sub || '&nbsp;') + '</div></div>';
  const watts = w => (w >= 1000 ? (w / 1000).toFixed(1) + ' kW' : Math.round(w) + ' W');
  const grade3 = (x, a, b) => (x < a ? 'good' : x < b ? 'ok' : 'poor');
  const dist = km => (km >= 1 ? km.toFixed(1) + ' km' : Math.round(km * 1000) + ' m');
  const when = (on, text) => (on ? text : '');

  // Why the polarisation loss is what it is: the spatial offset to the partner, and whether Faraday rotation is included.
  function farWhy(far, dx) {
    if (!far) return 'Faraday not included (press the button below to estimate it)';
    return 'Faraday ' + Math.round(far.me) + '° at your end'
      + (dx ? (far.dxOk ? ', ' + Math.round(far.dx) + '° at theirs' : ', theirs not estimated (Moon too low there)') : '');
  }
  function polWhy(dx, far, geo, delta) {
    const sp = dx ? 'spatial offset ' + Math.abs(delta).toFixed(0) + '° with ' + esc(dx.name)
      + (geo.dxTopo && geo.dxTopo.el > 0 ? '' : ' (Moon below their horizon now)') : 'no DX station selected, so no spatial offset';
    return sp + '; ' + farWhy(far, dx);
  }
  function polChip(b, dx) {
    const { geo, far, pol } = b, { linFixed, delta, mm, plE, plIn, plOut } = pol;
    if (!linFixed || !(dx || far)) return '';
    return chip('Polarisation', plIn.toFixed(1) + ' / ' + plOut.toFixed(1) + ' dB', 'you hear them / they hear you (net '
      + Math.abs(mm.fromPartner).toFixed(0) + '° / ' + Math.abs(mm.toPartner).toFixed(0) + '°)' + (far ? '; your echo ' + plE.toFixed(1) + ' dB' : '')
      + '. ' + polWhy(dx, far, geo, delta) + '; included in the margins. A rotatable, dual or circular antenna avoids it.', grade3(Math.max(plIn, plOut), 1, 3));
  }
  const groundGrade = g => (g >= 0 ? 'good' : g > -3 ? 'ok' : 'poor');
  function groundChip(S, a, cur, ex) {
    if (!(S.ground && a.hM > 0) || cur.el <= 0) return '';
    if (ex.groundBlocked) return chip('Ground reflection', 'not used', 'your obstruction profile is ' + cur.hz.toFixed(1)
      + '° high toward the Moon, so the ground in front is not taken as open (over ' + Prop.GROUND_OPEN_DEG + '°)');
    if (!ex.ground || !(Math.abs(ex.gDb) >= 0.05 || ex.groundK >= 0.5)) return '';
    return chip('Ground reflection', f2(ex.gDb) + ' dB each way', Prop.GROUNDS[S.ground].name + ', antenna ' + a.hM + ' m up: first lobe at '
      + ex.ground.lobeDeg.toFixed(1) + '°, reflection about ' + dist(ex.ground.reflKm) + ' out; ' + f2(2 * ex.gDb)
      + ' dB on your echo; ground noise +' + ex.groundK.toFixed(0) + ' K; included in the margins', groundGrade(ex.gDb));
  }
  function wxChip(ex) {
    if (!(ex.wxDb >= 0.05)) return '';
    const rain = ex.rainDb >= 0.05, cloud = ex.cloudDb >= 0.05;
    return chip('Rain and cloud', (2 * ex.wxDb).toFixed(1) + ' dB echo', when(rain, 'rain ' + ex.rainDb.toFixed(1) + ' dB') + when(rain && cloud, ', ')
      + when(cloud, 'cloud ' + ex.cloudDb.toFixed(1) + ' dB') + ' each way at your end, +' + Math.round(ex.wxK)
      + ' K noise; the partner’s weather is not known; included in the margins', grade3(ex.wxDb, 0.5, 2));
  }
  const ptChip = (ex, a) => (ex.point < 0.05 ? '' : chip('Pointing error', (2 * ex.point).toFixed(1) + ' dB echo', a.pointErr + '° off a '
    + fmtBeam(ex.beam) + ' beam: ' + ex.point.toFixed(1) + ' dB each way; included in the margins', grade3(ex.point, 0.5, 1.5)));
  function fadeChip(b, mode) {
    const { fade, fadeN, mIn, mOut } = b;
    return chip('Fading', '−' + fade.toFixed(1) + ' dB', 'to cover 90% of ' + (mode.txS >= 10 ? mode.txS + ' s transmissions' : '1 s of listening')
      + ' (about ' + (fadeN >= 10 ? Math.round(fadeN) : fadeN.toFixed(1)) + ' independent fades); margins then ' + f2(mIn - fade) + ' / ' + f2(mOut - fade)
      + ' dB. Not taken off the margins above', grade3(fade, 1, 3));
  }
  const atmChip = (aMe, cur) => (aMe < 0.05 ? '' : chip('Atmosphere', (2 * aMe).toFixed(1) + ' dB echo', 'gas absorption at ' + Math.max(0, cur.el).toFixed(0)
    + '° elevation, ' + aMe.toFixed(2) + ' dB each way (standard air, 7.5 g/m³ water vapour); included in the margins', grade3(aMe, 0.5, 2)));
  function beamChip(ec) {
    if (!(ec.beamE >= 0.05 || ec.beamP >= 0.05)) return '';
    return chip('Narrow beam', ec.beamE.toFixed(1) + ' dB echo', 'your ' + fmtBeam(ec.myBeam) + ' beam' + when(ec.beamP >= 0.05, ' and the partner’s ' + fmtBeam(ec.pBeam))
      + ' miss part of the echo from near the Moon’s edge (the Moon is ' + (2 * ec.moonR).toFixed(2) + '° across); ' + ec.beamP.toFixed(1)
      + ' dB on the path; included in the margins', grade3(ec.beamE, 1, 3));
  }
  function spreadChip(ec, mode, bw) {
    const dig = ec.f0E < 5 ? 1 : 0, word = mode.wsjt ? 'tone spacing' : 'bandwidth', loses = ec.spreadE >= 0.05 || ec.spreadP >= 0.05;
    return chip('Echo spread', (2 * ec.f0E).toFixed(dig) + ' Hz', 'limb to limb (libration); half the power within ' + (ec.w50E * 2 * ec.f0E).toFixed(dig) + ' Hz. '
      + (loses ? 'Your ' + bw + ' Hz ' + word + ' loses ' + ec.spreadE.toFixed(1) + ' dB of your echo, ' + ec.spreadP.toFixed(1) + ' dB on the path'
        + when(!ec.dxKnown, ' (partner assumed to see the same libration as you)') + '; included in the margins' : 'fits in your ' + bw + ' Hz ' + word), grade3(ec.spreadE, 1, 3));
  }
  function noiseChip(S, cur, b, ex) {
    const me = b.me;
    return chip('Your system noise', Math.round(me.ts) + ' K', 'sky ' + Math.round(me.sky) + ' + Moon ' + me.moon.toFixed(1)
      + when(S.freq >= 5000, ' (disk ' + Math.round(Link.moonTempK(S.freq, A.moonPhaseAfterFull(A.julian(cur.t)))) + ' K at this phase)')
      + ' + sidelobes ' + me.side + ' + atm ' + Math.round(me.atm) + when(ex.groundK >= 0.5, ' + ground ' + Math.round(ex.groundK))
      + when(ex.wxK >= 0.5, ' + rain/cloud ' + Math.round(ex.wxK)) + ', receiver ' + Math.round(me.tr));
  }

  const api = { esc, chip, grade3, when, watts, polChip, groundChip, wxChip, ptChip, fadeChip, atmChip, beamChip, spreadChip, noiseChip };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LinkChips = api;
})(globalThis);   // globalThis is window in a browser
