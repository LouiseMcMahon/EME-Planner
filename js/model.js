/* Model: the window analysis (where the Moon is, whether the obstruction or the Sun blocks it, and for how long), built on the
 * horizon, foliage, locator and sky-map modules; it also re-exports their functions so existing callers keep one name, Model. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const get = (name, file) => ((typeof module !== 'undefined' && module.exports) ? require('./' + file + '.js') : root[name]);
  // Stryker disable next-line StringLiteral: the global names are only used in the browser; a wrong file name fails every test
  const A = get('Astro', 'astro'), H = get('Horizon', 'horizon'), F = get('Foliage', 'foliage'), Lc = get('Locator', 'locator'), K = get('SkyMap', 'skymap');
  const { horizonAt, typeAt, depthAt, baseAt } = H, { seasonAt, lossDb } = F, { skyRatio, tSky, gradeOf } = K;
  // state: 0 below true horizon, 1 blocked by obstruction, 2 Sun in beam, 3 usable
  // Whether the Moon can be used at this sample, from where it is relative to the obstruction and the Sun: { state, loss (dB through foliage) }.
  function classify(c, me, freq, sunKeep) {
    const ok = c.sep < sunKeep ? 2 : 3;
    if (c.el < 0) return { state: 0, loss: 0 };
    if (c.el >= c.ceiling) return { state: ok, loss: 0 };
    // Behind an obstruction. Foliage may be passable at a cost in dB; solid obstructions (and anything below the minimum elevation) are not.
    // (c.ceiling = max(hz + margin, minEl), so below the ceiling and at or above minEl the Moon is always below hz + margin)
    // A solid base (a wall or building under the foliage) blocks completely up to its own top plus the margin.
    const L = c.el >= me.minEl && !(c.base > 0 && c.el < c.base + me.margin) ? lossDb(c.ty, freq, seasonAt(c.t, me.lat, me.season), me.lossTable, depthAt(me.horizon, c.az)) : Infinity;
    return L <= (me.maxLoss || 0) ? { state: ok, loss: L } : { state: 1, loss: 0 };
  }
  // The Moon seen from `me` (and from the DX station) at time t.
  function sampleFor(o, t) {
    const { me, dx, freq, sunKeep } = o, jd = A.julian(t), gm = A.gmstDeg(jd), mv = A.moonVec(jd), sv = A.sunVec(jd);
    const tm = A.topo(mv, gm, me.lat, me.lon), ts = A.topo(sv, gm, me.lat, me.lon);
    // Apparent (radio-refracted) elevations, ITU-R P.834: the Moon clears an obstruction a little earlier than its geometric position says.
    const elGeom = tm.el; if (me.refraction !== false) { tm.el += A.refractionDeg(tm.el, me.altKm); ts.el += A.refractionDeg(ts.el, me.altKm); }
    const sep = A.angleBetween(tm.v, ts.v), rd = A.vecToRaDec(mv), gal = A.eqToGal(rd.ra, rd.dec), ratio = skyRatio(gal.l, gal.b, freq, me.beam);
    const hz = horizonAt(me.horizon, tm.az), ty = typeAt(me.horizon, tm.az), base = baseAt(me.horizon, tm.az), ceiling = Math.max(hz + me.margin, me.minEl);
    const { state, loss } = classify({ el: tm.el, az: tm.az, sep, hz, ty, base, ceiling, t }, me, freq, sunKeep);
    const s = { t, az: tm.az, el: tm.el, elGeom, hz, ceiling, sep, sunEl: ts.el, sunAz: ts.az, d: Math.hypot(mv[0], mv[1], mv[2]), ratio,
      T: tSky(gal.l, gal.b, freq, me.beam), l: gal.l, b: gal.b, grade: gradeOf(ratio), state, dec: rd.dec, loss, ty };
    if (dx) {
      const td = A.topo(mv, gm, dx.lat, dx.lon);
      if (me.refraction !== false) td.el += A.refractionDeg(td.el, 0);
      s.dxEl = td.el; s.dxAz = td.az; s.mutual = state === 3 && td.el >= dx.minEl;
    }
    return s;
  }
  function analyze(o) {
    // Stryker disable next-line ArrayDeclaration: the array grows as it is filled
    const N = Math.round(o.days * 1440 / o.stepMin), S = new Array(N);
    for (let i = 0; i < N; i++) S[i] = sampleFor(o, o.start + i * o.stepMin * 60000);
    return S;
  }

  // Contiguous runs where pred(sample) is true -> summaries
  function windows(S, stepMin, pred, freq, me) {
    const out = [];
    let i = 0;
    while (i < S.length) {
      if (!pred(S[i])) { i++; continue; }
      let j = i;
      while (j + 1 < S.length && pred(S[j + 1])) j++;
      const seg = S.slice(i, j + 1);
      let peak = seg[0], rsum = 0, wloss = 0, tmin = Infinity, tmax = 0, sepMin = 999, dxPeak = -90;
      for (const s of seg) {
        if (s.el > peak.el) peak = s;
        rsum += s.ratio; wloss = Math.max(wloss, s.loss || 0); tmin = Math.min(tmin, s.T); tmax = Math.max(tmax, s.T);
        sepMin = Math.min(sepMin, s.sep);
        if (s.dxEl !== undefined) dxPeak = Math.max(dxPeak, s.dxEl);
      }
      const t0 = seg[0].t, t1 = seg[seg.length - 1].t + stepMin * 60000;
      const ratio = rsum / seg.length;
      out.push({ t0, t1, dur: t1 - t0, maxLoss: wloss, maxEl: peak.el, peakT: peak.t, peakAz: peak.az, ratio, grade: gradeOf(ratio),
        tmin, tmax, sepMin, dxPeak, dNear: Math.min(...seg.map(s => s.d)),
        dop0: A.dopplerHz(t0, me.lat, me.lon, freq), dop1: A.dopplerHz(t1, me.lat, me.lon, freq),
        plDb: 40 * Math.log10(peak.d / 384400) });
      i = j + 1;
    }
    return out;
  }

  const api = Object.assign({}, H, F, Lc, K, { analyze, windows, classify });
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Model = api;
})(globalThis);   // globalThis is window in a browser
