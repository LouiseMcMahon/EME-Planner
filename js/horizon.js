/* Horizon: the obstruction profile: elevation (and type, depth) per azimuth bin. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const A = (typeof module !== 'undefined' && module.exports) ? require('./astro.js') : root.Astro;
  /* ---------- Horizon (obstruction profile): elevation per azimuth bin ---------- */
  function makeHorizon(bin = 5, fill = 0) {
    return { bin, el: new Array(Math.round(360 / bin)).fill(fill) };
  }
  function horizonAt(h, az) {
    const n = h.el.length;
    return h.el[Math.floor(A.norm360(az) / h.bin) % n];
  }
  function resampleHorizon(h, bin) {
    const out = makeHorizon(bin, 0);
    for (let i = 0; i < out.el.length; i++) out.el[i] = horizonAt(h, (i + 0.5) * bin);
    if (h.ty) { out.ty = new Array(out.el.length).fill(0); for (let i = 0; i < out.ty.length; i++) out.ty[i] = typeAt(h, (i + 0.5) * bin); }
    // Stryker disable next-line UnaryOperator: every entry of the new array is overwritten by the loop, so the filler never shows
    if (h.tq) { out.tq = new Array(out.el.length).fill(-1); for (let i = 0; i < out.tq.length; i++) out.tq[i] = h.tq[Math.floor(A.norm360((i + 0.5) * bin) / h.bin) % h.el.length]; }
    if (h.dp) { out.dp = new Array(out.el.length).fill(0); for (let i = 0; i < out.dp.length; i++) out.dp[i] = h.dp[Math.floor(A.norm360((i + 0.5) * bin) / h.bin) % h.el.length]; }
    if (h.sb) out.sb = out.el.map((e, i) => Math.min(e, baseAt(h, (i + 0.5) * bin)));
    if (h.photo) out.photo = Object.assign({}, h.photo);
    return out;
  }
  function cloneHorizon(h) { const o = { bin: h.bin, el: h.el.slice() }; if (h.ty) o.ty = h.ty.slice(); if (h.tq) o.tq = h.tq.slice();
    if (h.dp) o.dp = h.dp.slice(); if (h.sb) o.sb = h.sb.slice(); if (h.photo) o.photo = Object.assign({}, h.photo); return o; }

  // foliage depth in metres for this direction; 0 or missing = use the default depth setting
  function depthAt(h, az) { return h.dp ? (h.dp[Math.floor(A.norm360(az) / h.bin) % h.el.length] || 0) : 0; }
  // Layers: el is the top of the whole obstruction (its silhouette) and ty is what the upper part is made of. sb, when present, is the top of a
  // solid base (wall, building, hill) under it, in degrees (0 or missing = no base). Only foliage above a base needs it: a solid column is solid all the way up.
  function baseAt(h, az) { return h.sb ? Math.min(h.sb[Math.floor(A.norm360(az) / h.bin) % h.el.length] || 0, horizonAt(h, az)) : 0; }
  function typeAt(h, az) { return h.ty ? (h.ty[Math.floor(A.norm360(az) / h.bin) % h.el.length] || 0) : 0; }
  // Raise (or, with force, set) the obstruction elevation across an azimuth span. A type marks the bins as foliage/solid and as user-confirmed.
  const ensure = (h, key, n, fill) => { if (!h[key]) h[key] = new Array(n).fill(fill); };
  const inArc = (c, az0, az1) => (az0 <= az1 ? (c >= az0 && c <= az1) : (c >= az0 || c <= az1));
  function paintBin(h, i, el, o) {
    h.el[i] = o.force ? el : Math.max(h.el[i], el);
    if (o.ty != null) { h.ty[i] = o.ty; h.tq[i] = 101; }
    if (o.dp != null) h.dp[i] = o.dp;
    if (o.base != null) { h.sb[i] = Math.min(o.base, h.el[i]); } else if (h.sb) h.sb[i] = Math.min(h.sb[i], h.el[i]);
  }
  function paintBlock(h, az0, az1, el, opts) {
    if (opts != null && typeof opts !== 'object') throw new TypeError('paintBlock: opts must be an object such as { force, ty, dp }');
    const o = opts || {}, n = h.el.length;
    if (o.ty != null) { ensure(h, 'ty', n, 0); ensure(h, 'tq', n, -1); }
    if (o.dp != null) ensure(h, 'dp', n, 0);
    if (o.base != null) ensure(h, 'sb', n, 0);
    for (let i = 0; i < n; i++) if (inArc((i + 0.5) * h.bin, az0, az1)) paintBin(h, i, el, o);
  }
  // Build a horizon from sparse (az, el) points by circular linear interpolation
  // The points either side of azimuth c (wrapping through north): the last at or before it and the first after it.
  function bracket(p, c) {
    let lo = null, hi = null;
    for (const q of p) { if (q.az <= c) lo = q; if (q.az > c && !hi) hi = q; }
    const last = p[p.length - 1];
    return { lo: lo || { az: last.az - 360, el: last.el }, hi: hi || { az: p[0].az + 360, el: p[0].el } };
  }
  function horizonFromPoints(pts, bin = 5) {
    const h = makeHorizon(bin, 0);
    if (!pts.length) return h;
    const p = pts.map(q => ({ az: A.norm360(q.az), el: q.el })).sort((a, b) => a.az - b.az);
    for (let i = 0; i < h.el.length; i++) {
      const c = (i + 0.5) * bin, { lo, hi } = bracket(p, c), f = (c - lo.az) / (hi.az - lo.az);
      h.el[i] = Math.round((lo.el + f * (hi.el - lo.el)) * 10) / 10;
    }
    return h;
  }

  const api = { makeHorizon, horizonAt, resampleHorizon, cloneHorizon, depthAt, typeAt, baseAt, paintBlock, horizonFromPoints };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Horizon = api;
})(globalThis);   // globalThis is window in a browser
