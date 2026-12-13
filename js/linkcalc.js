/* Link-budget calculations for the planner's "Your station and a partner" card, with no page code in it (no document, no window).
 * app.js reads the page, calls these with plain values and draws the result. Every number the card shows is worked out here.
 * ctx = { S, dx, iono }: S is the planner's saved settings, dx the selected DX station (or null), iono a Faraday.Iono (or null).
 * cur is one sample from Model.analyze (the Moon at the chosen time); a is your antenna entry for the band; mode is a Link.MODES entry. */
(function (root) {
  'use strict';
  // Browser: the other scripts have already put themselves on the global object. Node: load them.
  const dep = (name, file) => root[name] || require(file);
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const Link = dep('Link', './link.js'), Prop = dep('Prop', './prop.js'), Echo = dep('Echo', './echo.js'), Atmos = dep('Atmos', './atmos.js');
  // Stryker disable next-line StringLiteral: as above
  const A = dep('Astro', './astro.js'), M = dep('Model', './model.js'), Faraday = dep('Faraday', './faraday.js');
  const GROUND_OPEN_DEG = Prop.GROUND_OPEN_DEG, RAIN_H_DEFAULT = Prop.RAIN_H_DEFAULT;
  const DISH_GAIN_K = 26300;   // G = 26300 / beam^2 (degrees): the dish relation used for the partner's beam

  const antOk = a => !!a && Number.isFinite(a.gain) && a.pw > 0;
  const polOf = (a, f) => (a && a.pol) || Prop.defaultPol(f);
  const bandBeam = (S, f, a) => (a && a.beam) || (f === S.freq && S.beam) || Link.BASE[Link.nearestBand(f, Link.BASE)].hpbw;
  const isLinear = pol => pol === 'h' || pol === 'v';

  // Your end's extra effects at frequency f: ground reflection and ground noise, rain and cloud, pointing error.
  function groundPart(S, f, cur, a, r) {
    const pol = r.pol, beam = r.beam;
    if (!(S.ground && a && a.hM > 0 && cur.el > 0)) return;
    if (cur.hz > GROUND_OPEN_DEG) { r.groundBlocked = true; return; }
    r.ground = Prop.groundGain({ f, el: cur.el, hM: a.hM, ground: S.ground, pol, beam, roughM: S.roughM || 0 });
    r.gDb = r.ground ? r.ground.db : 0;
    r.groundK = Prop.groundNoiseK({ f, el: cur.el, ground: S.ground, pol, beam });
  }
  function linkExtras(S, f, cur, a) {
    const pol = polOf(a, f), el = Math.max(0, cur.el), beam = bandBeam(S, f, a), wx = S.wx || {};
    const r = { pol, beam, ground: null, groundBlocked: false, gDb: 0, groundK: 0, rainDb: 0, cloudDb: 0, wxDb: 0, wxK: 0, point: 0 };
    groundPart(S, f, cur, a, r);
    r.rainDb = Prop.rainDb(f, wx.rain, el, pol, wx.rainH || RAIN_H_DEFAULT, (S.altM || 0) / 1000);
    r.cloudDb = Prop.cloudDb(f, wx.cloud, el);
    r.wxDb = r.rainDb + r.cloudDb; r.wxK = Prop.absorbNoiseK(r.wxDb);
    r.point = Prop.pointingLossDb(a && a.pointErr, beam);
    r.extraK = r.groundK + r.wxK;
    return r;
  }

  // Beam and spreading losses (dB) for your own echo (E) and the path to a partner (P). Your beam is the one in My station,
  // else the band's typical station; the partner's comes from their gain.
  function echoLosses(ctx, f, cur, a, o) {
    const pGain = o.pGain, bw = o.bw, echoOnly = o.echoOnly, S = ctx.S, d = ctx.dx, myBeam = bandBeam(S, f, a);
    const pBeam = pGain > 0 ? Math.sqrt(DISH_GAIN_K / 10 ** (pGain / 10)) : Link.BASE[Link.nearestBand(f, Link.BASE)].hpbw;
    const me = { lat: S.lat, lon: S.lon }, f0E = Echo.dopplerHalfHz(f, cur.t, me);
    const specE = Echo.spectrum(f, { beamA: myBeam, beamB: myBeam, dKm: cur.d });
    const r = { myBeam, pBeam, f0E, moonR: Math.asin(Echo.R_MOON / cur.d) * 180 / Math.PI, dxKnown: !!d,
      beamE: Echo.beamLossDb(f, myBeam, myBeam, cur.d), spreadE: Echo.spreadLossDb(specE, f0E, bw), w50E: Echo.acfWidths(specE).w50 };
    if (echoOnly) return r;
    const f0P = d ? Echo.dopplerHalfHz(f, cur.t, me, { lat: d.lat, lon: d.lon }) : f0E;
    r.beamP = Echo.beamLossDb(f, myBeam, pBeam, cur.d);
    r.spreadP = Echo.spreadLossDb(Echo.spectrum(f, { beamA: myBeam, beamB: pBeam, dKm: cur.d }), f0P, bw);
    return r;
  }

  // Faraday rotation (degrees, one way) at your end and at the DX station's, when it has been switched on and the maps are loaded.
  function faradayAt(ctx, f, cur, dxTopo, dxEl) {
    const S = ctx.S, io = ctx.iono, d = ctx.dx;
    if (!(S.faraday && io)) return null;
    const rMe = Faraday.rotation(io, { lat: S.lat, lon: S.lon, az: cur.az, el: cur.el }, cur.t, f);
    const rDx = d && dxTopo && rMe ? Faraday.rotation(io, { lat: d.lat, lon: d.lon, az: dxTopo.az, el: dxEl }, cur.t, f) : null;
    return { me: rMe ? rMe.deg : 0, dx: rDx ? rDx.deg : 0, meOk: !!rMe, dxOk: !!rDx };
  }

  // Faraday rotation now, its rate of change over the hour either side, and what that means for a fixed linear antenna (null = too low).
  function faradayRate(ctx, cur) {
    const S = ctx.S, io = ctx.iono, pos = { lat: S.lat, lon: S.lon, az: cur.az, el: cur.el };
    const r = Faraday.rotation(io, pos, cur.t, S.freq); if (!r) return { r: null };
    const r2 = Faraday.rotation(io, pos, cur.t + 1800000, S.freq), r1 = Faraday.rotation(io, pos, cur.t - 1800000, S.freq), rate = r1 && r2 ? (r2.deg - r1.deg) : null;
    return { r, rate, turns: Math.abs(r.deg) / 360, mins: rate && Math.abs(rate) > 0.5 ? Math.round(45 / Math.abs(rate) * 60) : null };
  }

  // The partner's Moon elevation: the DX station's when one is selected, otherwise 30 degrees (ours).
  function partnerGeometry(ctx, cur) {
    const jd = A.julian(cur.t), gm = A.gmstDeg(jd), d = ctx.dx, dxTopo = d ? A.topo(A.moonVec(jd), gm, d.lat, d.lon) : null;
    return { jd, gm, dxTopo, dxEl: dxTopo ? dxTopo.el + A.refractionDeg(dxTopo.el, 0) : 30 };
  }
  function partnerSetup(S, lk) {
    const nb = Link.nearestBand(S.freq, Link.BASE), base = lk.partner === 'base';
    return { pg: base ? Link.BASE[nb].gain : lk.pGain, pp: base ? Link.BASE[nb].pw : lk.pPw, pTs: Link.NOISE[Link.nearestBand(S.freq)].ts };
  }
  function polarisation(ctx, cur, geo, ex, far) {
    const S = ctx.S, d = ctx.dx, linFixed = isLinear(ex.pol);
    const delta = d ? Link.spatialOffsetDeg(A.moonVec(geo.jd), geo.gm, S.lat, S.lon, d.lat, d.lon) : 0;
    const mm = Prop.polMismatch(delta, far ? far.me : 0, far ? far.dx : 0), loss = x => (linFixed ? Link.polLossDb(x) : 0);
    return { linFixed, delta, mm, plE: loss(mm.echo), plOut: loss(mm.toPartner), plIn: loss(mm.fromPartner) };
  }

  // Who can hear whom, from the two margins (dB above threshold; exactly 0 is just enough).
  const qso = (mIn, mOut) => (mIn >= 0 && mOut >= 0 ? 'both' : mIn >= 0 ? 'hearThem' : mOut >= 0 ? 'theyHearYou' : 'neither');

  // Everything the card shows: margins for your own echo, hearing the partner and being heard, and the power you would need.
  function budget(ctx, cur, a, lk, mode) {
    const S = ctx.S, f = S.freq, ex = linkExtras(S, f, cur, a), bw = mode.bw;
    const sysT = skyK => Link.systemTemp({ f, skyK, beam: a.beam || 0, dKm: cur.d, nf: a.nf || 0, rxLoss: a.rxLoss || 0, el: Math.max(0, cur.el),
      moonPhase: A.moonPhaseAfterFull(A.julian(cur.t)), extraK: ex.extraK });
    const geo = partnerGeometry(ctx, cur), aMe = Atmos.slantDb(f, Math.max(0, cur.el)), aDx = Atmos.slantDb(f, geo.dxEl > 0 ? geo.dxEl : 30);
    const me = sysT(cur.T), L = Link.pathLossDb(f, cur.d), partner = partnerSetup(S, lk), pg = partner.pg, pp = partner.pp, pTs = partner.pTs;
    const ec = echoLosses(ctx, f, cur, a, { pGain: lk.partner === 'base' ? null : pg, bw });
    const far = faradayAt(ctx, f, cur, geo.dxTopo, geo.dxEl), pol = polarisation(ctx, cur, geo, ex, far);
    const mine = ex.gDb - ex.wxDb - ex.point;   // your end only; counts twice for your own echo and once on a QSO path
    const echo = Link.snrDb({ pt: a.pw, gt: a.gain, txLoss: a.txLoss, gr: a.gain, rxLoss: a.rxLoss, f, dKm: cur.d }, me.ts, bw) - 2 * aMe - ec.beamE - ec.spreadE + 2 * mine - pol.plE;
    const common = aMe + aDx + ec.beamP + ec.spreadP;
    const iHear = Link.rxPowerDbw({ pt: pp, gt: pg, gr: a.gain, rxLoss: a.rxLoss, f, dKm: cur.d }) - Link.noiseDbw(me.ts, bw) - common + mine - pol.plIn;
    const theyHear = Link.rxPowerDbw({ pt: a.pw, gt: a.gain, txLoss: a.txLoss, gr: pg, f, dKm: cur.d }) - Link.noiseDbw(pTs, bw) - common + mine - pol.plOut;
    const echoM = echo - mode.snr, mIn = iHear - mode.snr, mOut = theyHear - mode.snr;
    const needDbw = mode.snr + Link.noiseDbw(me.ts, bw) + L + common - mine + pol.plIn - (a.gain - (a.rxLoss || 0));
    const fadeN = Prop.looks(ec.w50E * 2 * ec.f0E, mode.txS || 1);
    return { ex, geo, aMe, aDx, me, L, pg, pp, pTs, bw, ec, far, pol, mine, echo, echoM, iHear, theyHear, mIn, mOut, ok: qso(mIn, mOut) === 'both',
      need: needDbw, needW: 10 ** ((needDbw - pg) / 10), fadeN, fade: Prop.fadeAllowanceDb(fadeN, 0.9) };
  }

  // One row of the per-band table: your echo margin for each band you have entered an antenna for.
  function bandRow(ctx, f, cur, mode) {
    const S = ctx.S, a = S.ants[f], el = Math.max(0, cur.el), ex = linkExtras(S, f, cur, a);
    const ts = Link.systemTemp({ f, skyK: M.tSky(cur.l, cur.b, f, a.beam || 0), beam: a.beam || 0, dKm: cur.d, nf: a.nf || 0,
      rxLoss: a.rxLoss || 0, el, moonPhase: A.moonPhaseAfterFull(A.julian(cur.t)), extraK: ex.extraK }).ts;
    const e = echoLosses(ctx, f, cur, a, { pGain: null, bw: mode.bw, echoOnly: true });
    const far = isLinear(ex.pol) && S.faraday && ctx.iono ? Faraday.rotation(ctx.iono, { lat: S.lat, lon: S.lon, az: cur.az, el: cur.el }, cur.t, f) : null;
    const polLoss = far ? Link.polLossDb(2 * far.deg) : 0;   // a fixed linear antenna loses cos^2 of the there-and-back rotation
    const margin = Link.snrDb({ pt: a.pw, gt: a.gain, txLoss: a.txLoss, gr: a.gain, rxLoss: a.rxLoss, f, dKm: cur.d }, ts, mode.bw) - 2 * Atmos.slantDb(f, el) - e.beamE - e.spreadE
      + 2 * (ex.gDb - ex.wxDb - ex.point) - mode.snr - polLoss;
    return { f, gain: a.gain, pw: a.pw, ts, margin };
  }
  const bandRows = (ctx, cur, mode) => Object.keys(ctx.S.ants || {}).map(Number).filter(f => antOk(ctx.S.ants[f])).map(f => bandRow(ctx, f, cur, mode));

  // Hours the Moon is up, usable, good, mutual and through foliage at another site over `days` days, and its windows (for the site comparison).
  function siteStats(S, meFor, site, days, dxStation, startMs) {
    const step = 4, me = meFor(site.lat, site.lon, site.horizon);
    const samples = M.analyze({ start: startMs, days, stepMin: step, me, dx: dxStation ? { lat: dxStation.lat, lon: dxStation.lon, minEl: S.dxMinEl } : null, freq: S.freq, sunKeep: S.sunKeep });
    const h = step / 60; let up = 0, usable = 0, good = 0, mutual = 0, foliage = 0;
    for (const s of samples) {
      // Stryker disable next-line EqualityOperator: an elevation of exactly 0.0 cannot come out of a continuous ephemeris
      if (s.el >= 0) up += h;
      if (s.state === 3) { usable += h; if (s.grade === 0) good += h; if (s.loss > 0) foliage += h; }
      if (s.mutual) mutual += h;
    }
    const W = M.windows(samples, step, s => s.state === 3, S.freq, me);
    return { up, usable, good, mutual, foliage, n: W.length, longest: W.reduce((m, w) => Math.max(m, w.dur / 3600000), 0) };
  }

  // Site comparison rows with their statistics (stats(row) = siteStats for that row), best first: by mutual hours with a DX station, else by usable hours.
  function rankSites(rows, stats, byMutual) {
    const k = byMutual ? 'mutual' : 'usable';
    return rows.map(r => Object.assign(r, stats(r))).sort((a, b) => b[k] - a[k]);
  }

  const api = { rankSites, antOk, polOf, isLinear, linkExtras, echoLosses, faradayAt, faradayRate, bandBeam, partnerGeometry, partnerSetup,
    polarisation, budget, bandRow, bandRows, siteStats, qso };
  // Stryker disable next-line all: module wrapper (Node exports, browser global); both ends are exercised by the tests and the E2E suite
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LinkCalc = api;
})(globalThis);
