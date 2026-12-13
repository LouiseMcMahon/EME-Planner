/* How good each mutual moment is for a sked, not only whether it is possible: logic only (no page). For every sample where both stations
 * can see the Moon it adds up, in dB, what the planner models that changes with time on the path from your partner to you:
 *   path loss at the Moon's real distance (Handbook eq. 2), foliage loss at your end (ITU-R P.833, see Foliage), atmospheric absorption at
 *   both ends (ITU-R P.676, 1 GHz and up), your system noise as 10 log10(Ts) (sky, Moon, atmosphere, sidelobes, receiver), and, for a fixed
 *   linear antenna, the spatial polarisation offset between the two stations (Faraday rotation is not included).
 * The timeline colours each mutual moment by how far its total is above the best moment in the period shown. */
(function (root) {
  'use strict';
  const dep = (name, file) => root[name] || require(file);
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const Link = dep('Link', './link.js'), Atmos = dep('Atmos', './atmos.js'), A = dep('Astro', './astro.js'), Prop = dep('Prop', './prop.js');
  // Stryker disable next-line StringLiteral: as above
  const PV = dep('PlanView', './planview.js');

  // Ours: the colour scale runs from the best moment (0 dB) to this many dB worse; anything worse gets the last colour.
  const SPAN_DB = 6;
  // The planner's own good / ok / poor colours (as for sky noise), so green means best everywhere: at 0, SPAN_DB / 2 and SPAN_DB dB.
  const STOPS = [PV.COL.good, PV.COL.ok, PV.COL.poor];

  // What the total depends on besides the sample. a = your antenna entry for the band (or nothing), d = the DX station.
  function options(S, a, d) {
    const ant = a || {};
    return { f: S.freq, me: { lat: S.lat, lon: S.lon }, dx: { lat: d.lat, lon: d.lon }, beam: ant.beam || S.beam || 0,
      nf: Number.isFinite(ant.nf) ? ant.nf : null, rxLoss: ant.rxLoss || 0, pol: ant.pol || Prop.defaultPol(S.freq) };
  }

  // The parts of the total for one mutual sample s (a Model.analyze sample with dxEl), in dB.
  function parts(s, o) {
    const jd = A.julian(s.t), linear = o.pol === 'h' || o.pol === 'v';
    // No noise figure entered: the band's typical receiver (Handbook Table 30.8).
    const tr = o.nf === null ? Link.NOISE[Link.nearestBand(o.f)].tr : Link.trFromNf(o.nf);
    const ts = Link.systemTemp({ f: o.f, skyK: s.T, beam: o.beam, dKm: s.d, tr, rxLoss: o.rxLoss, el: s.el, moonPhase: A.moonPhaseAfterFull(jd) }).ts;
    const pol = linear ? Link.polLossDb(Link.spatialOffsetDeg(A.moonVec(jd), A.gmstDeg(jd), o.me.lat, o.me.lon, o.dx.lat, o.dx.lon)) : 0;
    const r = { path: Link.pathLossDb(o.f, s.d), foliage: s.loss || 0, atm: Atmos.slantDb(o.f, s.el) + Atmos.slantDb(o.f, s.dxEl), noise: 10 * Math.log10(ts), pol };
    r.total = r.path + r.foliage + r.atm + r.noise + r.pol;
    return r;
  }

  // For every sample: dB above the best mutual moment in the list (null where it is not mutual). best = lowest total (null if none).
  function series(samples, o) {
    const total = samples.map(s => (s.mutual ? parts(s, o).total : null));
    const vals = total.filter(v => v !== null), best = vals.length ? vals.reduce((m, v) => Math.min(m, v), Infinity) : null;
    return { best, excess: total.map(v => (v === null ? null : v - best)) };
  }

  const hex = (c, i) => parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16);
  // The bar colour for a moment x dB above the best.
  function color(x) {
    const p = Math.min(Math.max(x, 0), SPAN_DB) / SPAN_DB * (STOPS.length - 1), i = Math.min(Math.floor(p), STOPS.length - 2), k = p - i;
    const ch = j => Math.round(hex(STOPS[i], j) + (hex(STOPS[i + 1], j) - hex(STOPS[i], j)) * k);
    return 'rgb(' + ch(0) + ',' + ch(1) + ',' + ch(2) + ')';
  }
  const colors = excess => excess.map(x => (x === null ? null : color(x)));

  // CSS for the legend swatch: the scale from best to SPAN_DB worse.
  const gradientCss = () => 'linear-gradient(90deg,' + STOPS.join(',') + ')';
  const legend = () => '<span><i style="background:' + gradientCss() + '"></i>mutual: best time → ' + SPAN_DB + ' dB or more worse</span>';
  // What the "Now" line adds about this mutual moment (nothing when it is not mutual).
  function note(x) {
    if (x === null || x === undefined) return '';
    // Stryker disable next-line EqualityOperator: exactly 0.05 dB rounds to 0.1 either way and the words differ only in the branch, both tested
    return x < 0.05 ? ' · the best mutual time in this period' : ' · ' + x.toFixed(1) + ' dB more loss than the best mutual time in this period';
  }

  // Remembers the last result so scrubbing does not recompute it: get() recomputes only for new samples or new options.
  function cache() {
    let samples = null, key = null, res = null;
    return {
      get(list, o) {
        const k = JSON.stringify(o);
        if (list !== samples || k !== key) { samples = list; key = k; res = series(list, o); res.colors = colors(res.excess); }
        return res;
      },
    };
  }

  const api = { SPAN_DB, STOPS, options, parts, series, color, colors, gradientCss, legend, note, cache };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SkedLoss = api;
})(globalThis);   // globalThis is window in a browser
