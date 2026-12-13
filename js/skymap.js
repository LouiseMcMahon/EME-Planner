/* SkyMap: galactic sky noise from the 408 MHz map, smoothing, bright and cold patches, grades. */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  /* ---------- Galactic sky noise ----------
   * Source: the 2014 reprocessed Haslam 408 MHz all-sky map (Remazeilles et al. 2015), reduced to a 1-degree grid in
   * js/skymap-data.js by tools/build-skymap.js. Scaling to other bands is a single power law, ASSUMED index SPEC:
   *     T(f) = (T408 - T_CMB) * (f / 408 MHz)^-SPEC + T_CMB
   * The map is taken to include the 2.73 K microwave background, which is removed before scaling (an assumption: the map's
   * header does not state its zero level). Beamwidth: the sky is averaged with a Gaussian of the given FWHM, which is what
   * a real antenna does (side lobes and ground pickup are not modelled). If the map file is not loaded the old analytic
   * stand-in below is used instead; it is only a rough approximation of the map. */
  // Stryker disable next-line BlockStatement: an empty catch returns undefined, which means "no map" just like null
  const loadData = () => { try { return require('./skymap-data.js'); } catch (e) { return null; } },
    // Stryker disable next-line all: module wrapper (Node require, browser global)
    SM = (typeof module !== 'undefined' && module.exports) ? loadData() : root.SkyMapData,
    wrap = (x, n) => ((x % n) + n) % n,
    g = (x, s) => Math.exp(-(x * x) / (2 * s * s));
  function t408Analytic(l, b) {
    // Stryker disable next-line ArithmeticOperator: l + 180 and l - 180 are the same angle modulo 360
    const shifted = wrap(l + 180, 360);
    const lw = Math.abs(shifted - 180);
    const ang = Math.acos(Math.max(-1, Math.min(1, Math.cos(b * D2R) * Math.cos(l * D2R)))) * R2D;
    const plane = 25 + 120 * g(lw, 50) + 300 * g(lw, 8);
    return 17 + 25 * Math.exp(-Math.abs(b) / 20) + plane * g(b, 4) + 100 * g(ang, 20);
  }
  const SPEC = 2.6, CMB = 2.73;
  // grids: {n: columns, m: rows, step: degrees, v: Float32Array of K at 408 MHz, min}
  let base = null; const smoothCache = {};
  function baseGrid() {
    // Stryker disable next-line ConditionalExpression,LogicalOperator: this only caches the grid; rebuilding it every time gives the same grid
    if (!base && SM) {
      const v = new Float32Array(SM.data.length);
      // Stryker disable next-line EqualityOperator: writing one past the end of a typed array does nothing
      for (let i = 0; i < v.length; i++) v[i] = SM.data[i] * SM.scale;
      base = { n: SM.nl, m: SM.nb, step: 1, v }; base.min = Math.min(...v);
    }
    return base;
  }
  function gridAt(G, l, b) {   // bilinear, wrapping in longitude, clamped in latitude
    const x = wrap(l, 360) / G.step - 0.5, y = Math.max(0, Math.min(G.m - 1, (b + 90) / G.step - 0.5));
    const x0 = Math.floor(x), y0 = Math.min(G.m - 2, Math.floor(y)), fx = x - x0, fy = y - y0, n = G.n, xa = wrap(x0, n), xb = (xa + 1) % n;
    return (G.v[y0 * n + xa] * (1 - fx) + G.v[y0 * n + xb] * fx) * (1 - fy) + (G.v[(y0 + 1) * n + xa] * (1 - fx) + G.v[(y0 + 1) * n + xb] * fx) * fy;
  }
  // Gaussian-smoothed copy of the map for an antenna of this full-width-half-maximum (degrees)
  // block-average the 1-degree map down to step k (area weighted)
  function blockAverage(B, n, m, k) {
    const cv = new Float32Array(n * m);
    // Stryker disable next-line EqualityOperator: one more row or column writes past the array or into a cell that is overwritten later
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      let sum = 0, w = 0;
      for (let dj = 0; dj < k; dj++) {
        // Stryker disable next-line UnaryOperator: with +90 every weight changes sign, and the weighted mean does not change
        const b = -90 + j * k + dj + 0.5;
        const cw = Math.cos(b * D2R);
        for (let di = 0; di < k; di++) { sum += B.v[(j * k + dj) * 360 + i * k + di] * cw; w += cw; }
      }
      cv[j * n + i] = sum / w;
    }
    return cv;
  }
  // One cell of the Gaussian smoothing: the weighted mean of nearby cells, weighted by angular distance and by the cosine of latitude.
  function smoothCell(g, j, i) {
    const { cv, n, m, step, sigma, reach, rj } = g, b0 = -90 + (j + 0.5) * step, sb0 = Math.sin(b0 * D2R), cb0 = Math.cos(b0 * D2R);
    const ri = Math.min(n / 2, Math.ceil(reach / step / Math.max(cb0, 0.05)));
    let sum = 0, w = 0;
    for (let dj = Math.max(-j, -rj); dj <= Math.min(m - 1 - j, rj); dj++) {
      const jj = j + dj, b1 = -90 + (jj + 0.5) * step, sb1 = Math.sin(b1 * D2R), cb1 = Math.cos(b1 * D2R);
      for (let di = -ri; di <= ri; di++) {
        // Stryker disable next-line ArithmeticOperator: the cells at i + di and i - di have the same weight, and di runs over both
        const ii = wrap(i + di, n);
        const dl = (di * step) * D2R, cd = sb0 * sb1 + cb0 * cb1 * Math.cos(dl), d = Math.acos(Math.max(-1, Math.min(1, cd))) * R2D;
        if (d > reach) continue;
        const wt = Math.exp(-(d * d) / (2 * sigma * sigma)) * cb1; sum += cv[jj * n + ii] * wt; w += wt;
      }
    }
    return sum / w;
  }
  // Beamwidths are rounded to 0.5 degree and capped at 120 degrees, so the smoothed maps can be cached.
  const smoothKey = fwhm => Math.round(Math.min(fwhm, 120) * 2) / 2,
    // Cell size (degrees) of the smoothed map for a Gaussian of this sigma: wide beams use coarser cells.
    stepFor = sigma => (sigma < 2 ? 1 : sigma < 6 ? 2 : 3);
  function smoothed(fwhm) {
    const B = baseGrid(); if (!B || !(fwhm > 0.3)) return B;
    const key = smoothKey(fwhm); if (smoothCache[key]) return smoothCache[key];
    const sigma = key / 2.3548, step = stepFor(sigma), n = 360 / step, m = 180 / step;
    const reach = 3 * sigma;
    // Stryker disable next-line ArithmeticOperator: rj only limits how many rows are looked at; more rows are skipped by the reach test
    const rj = Math.ceil(reach / step);
    const g = { cv: blockAverage(B, n, m, step), n, m, step, sigma, reach, rj }, out = new Float32Array(n * m);
    // Stryker disable next-line EqualityOperator: one more row or column is written past the array or into a cell that is overwritten later
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) out[j * n + i] = smoothCell(g, j, i);
    return (smoothCache[key] = { n, m, step, v: out, min: Math.min(...out) });
  }
  const scale = (t408, f) => (Math.max(t408 - CMB, 0)) * Math.pow(f / 408, -SPEC) + CMB;
  const t408At = (l, b, beam) => { const G = smoothed(beam || 0); return G ? gridAt(G, l, b) : t408Analytic(l, b); };
  const t408 = t408At;   // exported name kept for older callers
  const tSky = (l, b, f, beam) => scale(t408At(l, b, beam), f);
  // "cold sky": the coldest direction in the (beam-smoothed) map, so the ratio says how much hotter than the best sky this is
  const tCold = (f, beam) => { const G = smoothed(beam || 0); return scale(G ? G.min : 17.3, f); };
  const skyRatio = (l, b, f, beam) => tSky(l, b, f, beam) / tCold(f, beam);
  const haveSkyMap = () => !!baseGrid();
  // The coldest patches of the map: local minima of a 5x5-degree box average, at least sepDeg apart. Derived from the data, not named.
  const spotCache = {}, candidateCache = {};
  // hot patches away from the plane (|b| >= minB), same method, brightest first
  function hotSpots(n = 3, sepDeg = 14, minB = 8) { return spots(1, n, sepDeg, minB); }
  function coldSpots(n = 3, sepDeg = 25) { return spots(-1, n, sepDeg, 0); }
  // Great-circle separation in degrees between two (l, b) points.
  const sepDegBetween = (o, p) => Math.acos(Math.max(-1, Math.min(1, Math.sin(o.b * D2R) * Math.sin(p.b * D2R) + Math.cos(o.b * D2R) * Math.cos(p.b * D2R) * Math.cos((o.l - p.l) * D2R)))) * R2D;
  // Area-weighted mean over a 5x5-degree box around (l, b) of the 1-degree map.
  function boxMean(B, l, b) {
    const T = (ll, bb) => B.v[Math.floor(bb + 90) * 360 + ((Math.floor(ll) % 360) + 360) % 360];
    let sum = 0, w = 0;
    for (let db = -2; db <= 2; db++) for (let dl = -2; dl <= 2; dl++) {
      const c = Math.cos((b + db + 0.5) * D2R);
      // Stryker disable next-line ArithmeticOperator: the box is symmetric, so l + dl and l - dl cover the same cells
      const ll = l + dl;
      sum += T(ll, b + db) * c; w += c;
    }
    return sum / w;
  }
  // Every grid point (1-degree steps, |b| >= minB) with its 5x5-degree box mean, ordered best first (hottest for sign 1, coldest for -1).
  // Kept apart from the choice of patches so that asking for other counts or separations does not repeat the work.
  function candidates(sign, minB) {
    // Stryker disable next-line StringLiteral: sign is 1 or -1, so sign and minB written one after the other cannot collide even without the '/'
    const B = baseGrid(), key = sign + '/' + minB;
    // Stryker disable next-line ConditionalExpression: this only caches the list; building it every time gives the same list
    if (candidateCache[key]) return candidateCache[key];
    const pts = [];
    for (let b = -88; b < 88; b++) for (let l = 0; l < 360; l++) if (Math.abs(b + 0.5) >= minB) pts.push({ l: l + 0.5, b: b + 0.5, t: boxMean(B, l, b) });
    // Stryker disable next-line ArithmeticOperator: dividing by the difference gives the same sign, so the same order unless two patches have exactly equal temperatures (none do in this map)
    pts.sort((x, y) => sign * (y.t - x.t));
    return (candidateCache[key] = pts);
  }
  function spots(sign, n, sepDeg, minB) {
    if (!baseGrid()) return [];
    const key = [sign, n, sepDeg, minB].join('/'); if (spotCache[key]) return spotCache[key];
    const out = [];
    for (const p of candidates(sign, minB)) { if (out.length >= n) break; if (out.every(o => sepDegBetween(o, p) > sepDeg)) out.push(p); }
    spotCache[key] = out; return out;
  }
  // 0 good, 1 ok, 2 poor
  // Sky-noise grade by how many times hotter than the coldest sky (our own thresholds, not from a paper)
  const GRADE = [2.2, 5],
    gradeOf = r => (r < GRADE[0] ? 0 : r < GRADE[1] ? 1 : 2);

  const api = { t408, t408Analytic, tSky, tCold, skyRatio, haveSkyMap, sepDegBetween, smoothKey, stepFor, blockAverage, smoothCell, coldSpots, hotSpots, SPEC, CMB, GRADE, gradeOf };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SkyMap = api;
})(globalThis);   // globalThis is window in a browser
