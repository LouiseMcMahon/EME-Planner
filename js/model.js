/* Model: horizon obstruction, galactic sky noise, Maidenhead, and the window analysis. */
(function (root) {
  'use strict';
  const A = (typeof module !== 'undefined' && module.exports) ? require('./astro.js') : root.Astro;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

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
    if (h.tq) { out.tq = new Array(out.el.length).fill(-1); for (let i = 0; i < out.tq.length; i++) out.tq[i] = h.tq[Math.floor(A.norm360((i + 0.5) * bin) / h.bin) % h.el.length]; }
    if (h.dp) { out.dp = new Array(out.el.length).fill(0); for (let i = 0; i < out.dp.length; i++) out.dp[i] = h.dp[Math.floor(A.norm360((i + 0.5) * bin) / h.bin) % h.el.length]; }
    if (h.photo) out.photo = Object.assign({}, h.photo);
    return out;
  }
  function cloneHorizon(h) { const o = { bin: h.bin, el: h.el.slice() }; if (h.ty) o.ty = h.ty.slice(); if (h.tq) o.tq = h.tq.slice();
    if (h.dp) o.dp = h.dp.slice(); if (h.photo) o.photo = Object.assign({}, h.photo); return o; }

  /* ---------- Obstruction types: what the obstruction is made of decides whether the Moon can shine through ----------
   * 0 = building / solid (also hills, walls, sheds): blocks completely. This is the default for anything untagged.
   * 1 = deciduous foliage: in leaf or bare.   2 = evergreen foliage.
   *
   * Foliage loss follows ITU-R Recommendation P.833 (attenuation in vegetation), woodland row: specific attenuation
   * gamma (dB/m) and a maximum attenuation Am (dB) at 105.9, 466.475, 949, 1852.2 and 2117.5 MHz, combined as
   *     A = Am * (1 - exp(-d * gamma / Am))        with d = path length through the foliage in metres.
   * We interpolate gamma (log-log) and Am (log-linear) between those frequencies, so every band gets a value.
   * The table was checked against the P.833-10 PDF itself (Table 1, page 3) on 2026-12-12: all ten values match.
   * What is NOT sourced: the leaf/bare/evergreen factors. P.833 says only that near 1 GHz trees in leaf attenuate
   * "about 20% more" than leafless ones, so in leaf = 1.1 and bare = 0.9 (a 1.22 ratio). Evergreen has no published split
   * that we found; it defaults to the in-leaf factor. All of depth and the three factors are editable.
   * Limits: the table is for terrestrial paths; the Moon crosses crowns at a slant, vertical polarisation sees more loss
   * below 1 GHz (trunks), and foliage also adds noise (it is a lossy thing at about ambient temperature). Not modelled. */
  const TYPES = [{ id: 0, key: 'solid', label: 'Building / solid' }, { id: 1, key: 'decid', label: 'Deciduous foliage' }, { id: 2, key: 'evergreen', label: 'Evergreen foliage' }];
  const ITU_WOODLAND = [[105.9, 0.04, 9.4], [466.475, 0.12, 18.0], [949, 0.17, 26.5], [1852.2, 0.30, 29.0], [2117.5, 0.34, 34.1]];   // MHz, gamma dB/m, Am dB
  // Foliage depth presets are rough guesses of how much foliage the Moon path crosses; pick the one that matches the obstruction
  const DEPTHS = [{ m: 2, label: 'Hedge or thin screen (2 m)' }, { m: 4, label: 'Single garden tree (4 m)' },
    { m: 8, label: 'Small group of trees (8 m)' }, { m: 15, label: 'Dense belt of trees (15 m)' }, { m: 30, label: 'Woodland (30 m)' }];
  const DEF_LOSS = { depth: 4, decid_bare: 0.9, decid_leaf: 1.1, evergreen: 1.1 };
  function woodland(freq) {
    const T = ITU_WOODLAND, n = T.length;
    let i = 0;
    if (freq >= T[n - 1][0]) i = n - 2; else if (freq > T[0][0]) while (freq > T[i + 1][0]) i++;
    const [f0, g0, a0] = T[i], [f1, g1, a1] = T[i + 1], t = (Math.log(freq) - Math.log(f0)) / (Math.log(f1) - Math.log(f0));
    return { gamma: Math.exp(Math.log(g0) + t * (Math.log(g1) - Math.log(g0))), am: Math.min(40, Math.max(1, a0 + t * (a1 - a0))),
      extrapolated: freq < T[0][0] || freq > T[n - 1][0] };
  }
  /* Other published foliage models, for comparison only (the planner does not use them):
   * - ITU-R P.833-10 equation (4), slant paths through Austrian pine woodland: L = 0.25 f^0.39 d^0.25 el^0.05 (f MHz, d m, el degrees).
   * - Weissberger modified exponential decay (f in GHz, d in m): 0.45 f^0.284 d for d <= 14 m, 1.33 f^0.284 d^0.588 above (up to 400 m).
   *   As printed in Zhang et al., arXiv:1902.06798, read from its HTML version.
   * - P.833-10 equation (2): Am = A1 f^alpha (f MHz) from three measurement campaigns: Rio 0.18, 0.752; Mulhouse 1.15, 0.43; St Petersburg 1.37, 0.42. */
  const ituSlant = (fMHz, d, el) => 0.25 * Math.pow(fMHz, 0.39) * Math.pow(d, 0.25) * Math.pow(el, 0.05);
  const weissberger = (fMHz, d) => { const g = fMHz / 1000; return d <= 14 ? 0.45 * Math.pow(g, 0.284) * d : 1.33 * Math.pow(g, 0.284) * Math.pow(d, 0.588); };
  const AM_FITS = [{ place: 'Rio de Janeiro (park, tropical trees)', a1: 0.18, alpha: 0.752 }, { place: 'Mulhouse (forest)', a1: 1.15, alpha: 0.43 },
    { place: 'St Petersburg (mixed forest)', a1: 1.37, alpha: 0.42 }];
  // foliage depth in metres for this direction; 0 or missing = use the default depth setting
  function depthAt(h, az) { return h.dp ? (h.dp[Math.floor(A.norm360(az) / h.bin) % h.el.length] || 0) : 0; }
  function typeAt(h, az) { return h.ty ? (h.ty[Math.floor(A.norm360(az) / h.bin) % h.el.length] || 0) : 0; }
  // 'leaf' or 'bare' on a given date; setting 'auto' uses the hemisphere and date (northern leaf season roughly 25 Apr to 15 Oct)
  function seasonAt(t, lat, setting) {
    if (setting === 'leaf' || setting === 'bare') return setting;
    const d = new Date(t), doy = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
    const leafN = doy >= 115 && doy <= 288;
    return ((lat >= 0) ? leafN : !leafN) ? 'leaf' : 'bare';
  }
  // extra loss in dB for passing through an obstruction of this type; Infinity = completely blocked
  function lossDb(ty, freq, season, table, depth) {
    if (!ty) return Infinity;
    const t = Object.assign({}, DEF_LOSS, table || {}), w = woodland(freq);
    if (depth > 0) t.depth = depth;
    const k = ty === 2 ? t.evergreen : (season === 'leaf' ? t.decid_leaf : t.decid_bare);
    return w.am * (1 - Math.exp(-t.depth * w.gamma * k / w.am));
  }

  // Raise (or, with force, set) the obstruction elevation across an azimuth span. A type marks the bins as foliage/solid and as user-confirmed.
  function paintBlock(h, az0, az1, el, opts) {
    const { force, ty, dp } = opts || {};
    const n = h.el.length;
    if (ty != null && !h.ty) h.ty = new Array(n).fill(0);
    if (ty != null && !h.tq) h.tq = new Array(n).fill(-1);
    if (dp != null && !h.dp) h.dp = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const c = (i + 0.5) * h.bin;
      const inside = az0 <= az1 ? (c >= az0 && c <= az1) : (c >= az0 || c <= az1);
      if (inside) { h.el[i] = force ? el : Math.max(h.el[i], el); if (ty != null) { h.ty[i] = ty; h.tq[i] = 101; } if (dp != null) h.dp[i] = dp; }
    }
  }
  // Build a horizon from sparse (az, el) points by circular linear interpolation
  function horizonFromPoints(pts, bin = 5) {
    const h = makeHorizon(bin, 0);
    if (!pts.length) return h;
    const p = pts.map(q => ({ az: A.norm360(q.az), el: q.el })).sort((a, b) => a.az - b.az);
    for (let i = 0; i < h.el.length; i++) {
      const c = (i + 0.5) * bin;
      let lo = null, hi = null;
      for (const q of p) { if (q.az <= c) lo = q; if (q.az > c && !hi) hi = q; }
      if (!lo) lo = { az: p[p.length - 1].az - 360, el: p[p.length - 1].el };
      if (!hi) hi = { az: p[0].az + 360, el: p[0].el };
      const f = hi.az === lo.az ? 0 : (c - lo.az) / (hi.az - lo.az);
      h.el[i] = Math.round((lo.el + f * (hi.el - lo.el)) * 10) / 10;
    }
    return h;
  }

  /* ---------- Maidenhead locators ---------- */
  function locToLatLon(s) {
    s = String(s).trim();
    if (!/^[A-Ra-r]{2}\d\d([A-Xa-x]{2}(\d\d)?)?$/.test(s)) return null;
    s = s.toUpperCase();
    let lon = -180 + (s.charCodeAt(0) - 65) * 20 + Number(s[2]) * 2;
    let lat = -90 + (s.charCodeAt(1) - 65) * 10 + Number(s[3]);
    let w = 2, h = 1;
    if (s.length >= 6) {
      lon += (s.charCodeAt(4) - 65) * (2 / 24); lat += (s.charCodeAt(5) - 65) * (1 / 24);
      w = 2 / 24; h = 1 / 24;
    }
    if (s.length >= 8) {
      lon += Number(s[6]) * (2 / 240); lat += Number(s[7]) * (1 / 240);
      w = 2 / 240; h = 1 / 240;
    }
    return { lat: lat + h / 2, lon: lon + w / 2 };
  }
  function latLonToLoc(lat, lon) {
    lon = lon + 180; lat = lat + 90;
    const f1 = Math.floor(lon / 20), f2 = Math.floor(lat / 10);
    const s1 = Math.floor((lon % 20) / 2), s2 = Math.floor(lat % 10);
    const u1 = Math.floor(((lon % 2) / 2) * 24), u2 = Math.floor(((lat % 1)) * 24);
    return String.fromCharCode(65 + f1, 65 + f2) + s1 + s2 + String.fromCharCode(97 + u1, 97 + u2);
  }
  // "IO91wm" or "51.5, -0.12" -> {lat, lon}
  function parseLocation(str) {
    const s = String(str).trim();
    const loc = locToLatLon(s);
    if (loc) return loc;
    const m = s.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      const lat = +m[1], lon = +m[2];
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
    }
    return null;
  }

  /* ---------- Galactic sky noise ----------
   * Source: the 2014 reprocessed Haslam 408 MHz all-sky map (Remazeilles et al. 2015), reduced to a 1-degree grid in
   * js/skymap-data.js by tools/build-skymap.js. Scaling to other bands is a single power law, ASSUMED index SPEC:
   *     T(f) = (T408 - T_CMB) * (f / 408 MHz)^-SPEC + T_CMB
   * The map is taken to include the 2.73 K microwave background, which is removed before scaling (an assumption: the map's
   * header does not state its zero level). Beamwidth: the sky is averaged with a Gaussian of the given FWHM, which is what
   * a real antenna does (side lobes and ground pickup are not modelled). If the map file is not loaded the old analytic
   * stand-in below is used instead; it is only a rough approximation of the map. */
  const SM = (typeof module !== 'undefined' && module.exports) ? (() => { try { return require('./skymap-data.js'); } catch (e) { return null; } })() : root.SkyMapData;
  const g = (x, s) => Math.exp(-(x * x) / (2 * s * s));
  function t408Analytic(l, b) {
    const lw = Math.abs(((l + 180) % 360 + 360) % 360 - 180);
    const ang = Math.acos(Math.max(-1, Math.min(1, Math.cos(b * D2R) * Math.cos(l * D2R)))) * R2D;
    const plane = 25 + 120 * g(lw, 50) + 300 * g(lw, 8);
    return 17 + 25 * Math.exp(-Math.abs(b) / 20) + plane * g(b, 4) + 100 * g(ang, 20);
  }
  const SPEC = 2.6, CMB = 2.73;
  // grids: {n: columns, m: rows, step: degrees, v: Float32Array of K at 408 MHz, min}
  let base = null; const smoothCache = {};
  function baseGrid() {
    if (!base && SM) { const v = new Float32Array(SM.data.length); for (let i = 0; i < v.length; i++) v[i] = SM.data[i] * SM.scale;
      base = { n: SM.nl, m: SM.nb, step: 1, v }; base.min = Math.min(...v); }
    return base;
  }
  function gridAt(G, l, b) {   // bilinear, wrapping in longitude, clamped in latitude
    const x = ((l % 360) + 360) % 360 / G.step - 0.5, y = Math.max(0, Math.min(G.m - 1, (b + 90) / G.step - 0.5));
    const x0 = Math.floor(x), y0 = Math.min(G.m - 2, Math.floor(y)), fx = x - x0, fy = y - y0, n = G.n, xa = ((x0 % n) + n) % n, xb = (xa + 1) % n;
    return (G.v[y0 * n + xa] * (1 - fx) + G.v[y0 * n + xb] * fx) * (1 - fy) + (G.v[(y0 + 1) * n + xa] * (1 - fx) + G.v[(y0 + 1) * n + xb] * fx) * fy;
  }
  // Gaussian-smoothed copy of the map for an antenna of this full-width-half-maximum (degrees)
  function smoothed(fwhm) {
    const B = baseGrid(); if (!B || !(fwhm > 0.3)) return B;
    const key = Math.round(Math.min(fwhm, 120) * 2) / 2; if (smoothCache[key]) return smoothCache[key];
    const sigma = key / 2.3548, step = sigma < 2 ? 1 : sigma < 6 ? 2 : 3, n = 360 / step, m = 180 / step, k = step;
    // block-average the 1-degree map down to this step (area weighted)
    const cv = new Float32Array(n * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      let sum = 0, w = 0; for (let dj = 0; dj < k; dj++) { const b = -90 + j * k + dj + 0.5, cw = Math.cos(b * D2R);
        for (let di = 0; di < k; di++) { sum += B.v[(j * k + dj) * 360 + i * k + di] * cw; w += cw; } }
      cv[j * n + i] = sum / w;
    }
    const out = new Float32Array(n * m), reach = 3 * sigma, rj = Math.ceil(reach / step);
    for (let j = 0; j < m; j++) {
      const b0 = -90 + (j + 0.5) * step, sb0 = Math.sin(b0 * D2R), cb0 = Math.cos(b0 * D2R);
      const ri = Math.min(n / 2, Math.ceil(reach / step / Math.max(cb0, 0.05)));
      for (let i = 0; i < n; i++) {
        let sum = 0, w = 0;
        for (let dj = Math.max(-j, -rj); dj <= Math.min(m - 1 - j, rj); dj++) {
          const jj = j + dj, b1 = -90 + (jj + 0.5) * step, sb1 = Math.sin(b1 * D2R), cb1 = Math.cos(b1 * D2R);
          for (let di = -ri; di <= ri; di++) {
            const ii = ((i + di) % n + n) % n, dl = (di * step) * D2R, cd = sb0 * sb1 + cb0 * cb1 * Math.cos(dl), d = Math.acos(Math.max(-1, Math.min(1, cd))) * R2D;
            if (d > reach) continue; const wt = Math.exp(-(d * d) / (2 * sigma * sigma)) * cb1; sum += cv[jj * n + ii] * wt; w += wt;
          }
        }
        out[j * n + i] = sum / w;
      }
    }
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
  const spotCache = {};
  // hot patches away from the plane (|b| >= minB), same method, brightest first
  function hotSpots(n = 3, sepDeg = 14, minB = 8) { return spots(1, n, sepDeg, minB); }
  function coldSpots(n = 3, sepDeg = 25) { return spots(-1, n, sepDeg, 0); }
  function spots(sign, n, sepDeg, minB) {
    const B = baseGrid(); if (!B) return [];
    const key = sign + '/' + n + '/' + sepDeg + '/' + minB; if (spotCache[key]) return spotCache[key];
    const T = (l, b) => B.v[Math.floor(b + 90) * 360 + ((Math.floor(l) % 360) + 360) % 360], pts = [];
    for (let b = -88; b < 88; b++) for (let l = 0; l < 360; l++) {
      let sum = 0, w = 0; for (let db = -2; db <= 2; db++) for (let dl = -2; dl <= 2; dl++) { const c = Math.cos((b + db + 0.5) * D2R); sum += T(l + dl, b + db) * c; w += c; }
      if (Math.abs(b + 0.5) >= minB) pts.push({ l: l + 0.5, b: b + 0.5, t: sum / w });
    }
    pts.sort((x, y) => sign < 0 ? x.t - y.t : y.t - x.t); const out = [];
    for (const p of pts) { if (out.length >= n) break;
      if (out.every(o => Math.acos(Math.max(-1,
        Math.min(1, Math.sin(o.b * D2R) * Math.sin(p.b * D2R) + Math.cos(o.b * D2R) * Math.cos(p.b * D2R) * Math.cos((o.l - p.l) * D2R)))) * R2D > sepDeg)) out.push(p); }
    spotCache[key] = out; return out;
  }
  // 0 good, 1 ok, 2 poor
  // Sky-noise grade by how many times hotter than the coldest sky (our own thresholds, not from a paper)
  const GRADE = [2.2, 5];
  const gradeOf = r => (r < GRADE[0] ? 0 : r < GRADE[1] ? 1 : 2);

  /* ---------- Analysis ---------- */
  // state: 0 below true horizon, 1 blocked by obstruction, 2 Sun in beam, 3 usable
  function analyze(o) {
    const { start, days, stepMin, me, dx, freq, sunKeep } = o;
    const N = Math.round(days * 1440 / stepMin);
    const S = new Array(N);
    for (let i = 0; i < N; i++) {
      const t = start + i * stepMin * 60000;
      const jd = A.julian(t), gm = A.gmstDeg(jd);
      const mv = A.moonVec(jd), sv = A.sunVec(jd);
      const tm = A.topo(mv, gm, me.lat, me.lon), ts = A.topo(sv, gm, me.lat, me.lon);
      // Apparent (radio-refracted) elevations, ITU-R P.834: the Moon clears an obstruction a little earlier than its geometric position says.
      const elGeom = tm.el; if (me.refraction !== false) { tm.el += A.refractionDeg(tm.el, me.altKm); ts.el += A.refractionDeg(ts.el, me.altKm); }
      const sep = A.angleBetween(tm.v, ts.v);
      const rd = A.vecToRaDec(mv), gal = A.eqToGal(rd.ra, rd.dec);
      const ratio = skyRatio(gal.l, gal.b, freq, me.beam);
      const hz = horizonAt(me.horizon, tm.az), ty = typeAt(me.horizon, tm.az);
      const ceiling = Math.max(hz + me.margin, me.minEl);
      let state = 0, loss = 0;
      if (tm.el >= 0) {
        if (tm.el >= ceiling) state = sep < sunKeep ? 2 : 3;
        else {
          // Behind an obstruction. Foliage may be passable at a cost in dB; solid obstructions (and anything below the minimum elevation) are not.
          const L = (tm.el < hz + me.margin && tm.el >= me.minEl) ? lossDb(ty, freq, seasonAt(t, me.lat, me.season), me.lossTable, depthAt(me.horizon, tm.az)) : Infinity;
          if (L <= (me.maxLoss || 0)) { loss = L; state = sep < sunKeep ? 2 : 3; } else state = 1;
        }
      }
      const d = Math.hypot(mv[0], mv[1], mv[2]);
      const s = { t, az: tm.az, el: tm.el, elGeom, hz, ceiling, sep, sunEl: ts.el, sunAz: ts.az, d, ratio,
        T: tSky(gal.l, gal.b, freq, me.beam), l: gal.l, b: gal.b, grade: gradeOf(ratio), state, dec: rd.dec, loss, ty };
      if (dx) {
        const td = A.topo(mv, gm, dx.lat, dx.lon);
        if (me.refraction !== false) td.el += A.refractionDeg(td.el, 0);
        s.dxEl = td.el; s.dxAz = td.az;
        s.mutual = state === 3 && td.el >= dx.minEl;
      }
      S[i] = s;
    }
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

  const api = { makeHorizon, horizonAt, resampleHorizon, cloneHorizon, TYPES, DEF_LOSS, DEPTHS, ITU_WOODLAND, woodland, ituSlant,
    weissberger, AM_FITS, typeAt, depthAt, seasonAt, lossDb, paintBlock, horizonFromPoints, locToLatLon, latLonToLoc,
    parseLocation, t408, t408Analytic, tSky, tCold, skyRatio, haveSkyMap, coldSpots, hotSpots, SPEC, CMB, GRADE, gradeOf, analyze, windows };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Model = api;
})(typeof window !== 'undefined' ? window : globalThis);
