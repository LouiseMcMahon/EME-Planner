/* RainProp: rain (ITU-R P.838-3) and cloud (ITU-R P.840-9) attenuation on the slant path, and the noise an absorber adds. */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180;
  /* ---------- rain: ITU-R P.838-3 ---------- */
  const P838 = {
    kH: { a: [-5.33980, -0.35351, -0.23789, -0.94158], b: [-0.10008, 1.26970, 0.86036, 0.64552], c: [1.13098, 0.45400, 0.15354, 0.16817], m: -0.18961, cc: 0.71147 },
    kV: { a: [-3.80595, -3.44965, -0.39902, 0.50167], b: [0.56934, -0.22911, 0.73042, 1.07319], c: [0.81061, 0.51059, 0.11899, 0.27195], m: -0.16398, cc: 0.63297 },
    aH: { a: [-0.14318, 0.29591, 0.32177, -5.37610, 16.1721], b: [1.82442, 0.77564, 0.63773, -0.96230, -3.29980],
      c: [-0.55187, 0.19822, 0.13164, 1.47828, 3.43990], m: 0.67849, cc: -1.95537 },
    aV: { a: [-0.07771, 0.56727, -0.20238, -48.2991, 48.5833], b: [2.33840, 0.95545, 1.14520, 0.791669, 0.791459],
      c: [-0.76284, 0.54039, 0.26809, 0.116226, 0.116479], m: -0.053739, cc: 0.83433 },
  };
  function p838sum(t, fGHz) { const x = Math.log10(fGHz); let s = 0; for (let j = 0; j < t.a.length; j++) s += t.a[j] * Math.exp(-(((x - t.b[j]) / t.c[j]) ** 2));
    return s + t.m * x + t.cc; }
  function rainCoeffs(fGHz) {
    return { kH: 10 ** p838sum(P838.kH, fGHz), kV: 10 ** p838sum(P838.kV, fGHz), aH: p838sum(P838.aH, fGHz), aV: p838sum(P838.aV, fGHz) };
  }
  // equations (4), (5): path elevation theta, polarisation tilt tau (0 horizontal, 90 vertical, 45 circular)
  function rainKAlpha(fGHz, elDeg, tauDeg) {
    const c = rainCoeffs(fGHz), q = Math.cos(elDeg * D2R) ** 2 * Math.cos(2 * tauDeg * D2R);
    const k = (c.kH + c.kV + (c.kH - c.kV) * q) / 2, a = (c.kH * c.aH + c.kV * c.aV + (c.kH * c.aH - c.kV * c.aV) * q) / (2 * k);
    return { k, a };
  }
  const tauFor = pol => pol === 'h' ? 0 : pol === 'v' ? 90 : 45;
  const RE_EFF = 8500;        // km, effective Earth radius for the slant path (4/3 rule)
  // length (km) of the slant path from altitude hsKm up to hTopKm at elevation el, spherical Earth (ours)
  function slantKm(elDeg, hsKm, hTopKm) {
    const H = hTopKm - hsKm;
    // Stryker disable next-line EqualityOperator: for H = 0 the formula below also gives exactly 0
    if (!(H > 0)) return 0;
    const r = RE_EFF + hsKm, s = Math.sin(Math.max(0, elDeg) * D2R);
    return Math.sqrt(r * r * s * s + 2 * r * H + H * H) - r * s;
  }
  // rain attenuation one way (dB): uniform rain rate R (mm/h) from the station up to the rain height (ours: no path reduction factor)
  function rainDb(fMHz, R, elDeg, pol, hRainKm, hsKm) {
    if (fMHz < 1000) return 0;
    // Stryker disable next-line EqualityOperator: for R = 0 the power law gives 0 as well (alpha is positive)
    if (!(R > 0)) return 0;
    const ka = rainKAlpha(fMHz / 1000, Math.max(0, elDeg), tauFor(pol));
    return ka.k * R ** ka.a * slantKm(elDeg, hsKm || 0, hRainKm);
  }

  /* ---------- cloud: ITU-R P.840-9 ---------- */
  function cloudKl(fGHz, TK) {           // equations (2)-(10), (dB/km)/(g/m3)
    const th = 300 / TK, e0 = 77.66 + 103.3 * (th - 1), e1 = 0.0671 * e0, e2 = 3.52;
    const fp = 20.20 - 146 * (th - 1) + 316 * (th - 1) ** 2, fs = 39.8 * fp;
    const ei = fGHz * (e0 - e1) / (fp * (1 + (fGHz / fp) ** 2)) + fGHz * (e1 - e2) / (fs * (1 + (fGHz / fs) ** 2));
    const er = (e0 - e1) / (1 + (fGHz / fp) ** 2) + (e1 - e2) / (1 + (fGHz / fs) ** 2) + e2, eta = (2 + er) / ei;
    return 0.819 * fGHz / (ei * (1 + eta * eta));
  }
  const P840_A = { A1: 0.1522, A2: 11.51, A3: -10.4912, f1: -23.9589, f2: 219.2096, s1: 3.2991e3, s2: 2.7595e6 };
  function cloudKL(fGHz) {               // equation (12), dB/mm of integrated liquid water
    const p = P840_A;
    return cloudKl(fGHz, 273.75) * (p.A1 * Math.exp(-((fGHz - p.f1) ** 2) / p.s1) + p.A2 * Math.exp(-((fGHz - p.f2) ** 2) / p.s2) + p.A3);
  }
  // equation (11); P.840 states 5 <= elevation <= 90, so lower elevations use 5 deg (ours)
  function cloudDb(fMHz, Lmm, elDeg) {
    if (fMHz < 1000) return 0;
    // Stryker disable next-line EqualityOperator: for Lmm = 0 the product below is 0 as well
    if (!(Lmm > 0)) return 0;
    return cloudKL(fMHz / 1000) * Lmm / Math.sin(Math.max(5, elDeg) * D2R); }
  // noise from an absorbing layer at mean temperature Tm: T = Tm (1 - 10^(-A/10)) (same 275 K as js/atmos.js)
  const T_MEDIUM = 275;
  const absorbNoiseK = aDb => T_MEDIUM * (1 - 10 ** (-aDb / 10));

  // Does weather matter on this band? Yes when a heavy storm (50 mm/h to 3 km, horizontal polarisation) plus 1 mm of cloud, seen at 15 degrees
  // elevation, costs at least 0.1 dB one way. Below that the rain and cloud inputs are hidden. All four numbers are ours (a judgement, not a standard).
  const WX_MATTERS = { rainMmh: 50, cloudMm: 1, elDeg: 15, hRainKm: 3, db: 0.1 };
  function weatherMatters(fMHz) {
    const w = WX_MATTERS;
    // Stryker disable next-line EqualityOperator: a loss exactly equal to the threshold cannot come out of this continuous formula
    return rainDb(fMHz, w.rainMmh, w.elDeg, 'h', w.hRainKm, 0) + cloudDb(fMHz, w.cloudMm, w.elDeg) >= w.db;
  }

  const api = { P838, rainCoeffs, rainKAlpha, tauFor, RE_EFF, slantKm, rainDb, cloudKl, cloudKL, P840_A, cloudDb, T_MEDIUM, absorbNoiseK, WX_MATTERS, weatherMatters };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RainProp = api;
})(globalThis);   // globalThis is window in a browser
