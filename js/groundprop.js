/* GroundProp: ground reflection ("ground gain") and ground noise: Fresnel coefficients over ITU-R P.527 ground, roughness, Gaussian beam. */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, LN2 = Math.LN2;
  const lamM = fMHz => 299.792458 / fMHz;
  /* ---------- complex helpers ---------- */
  const cx = (re, im) => ({ re, im: im || 0 });
  const add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im);
  const mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
  const div = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
  // square root of a number whose imaginary part is negative (lossy ground), taking the root that also has a negative imaginary part
  const csqrt = a => { const r = Math.hypot(a.re, a.im), re = Math.sqrt((r + a.re) / 2), im = Math.sqrt(Math.max(0, (r - a.re) / 2)); return cx(re, -im); };
  const cabs = a => Math.hypot(a.re, a.im);

  /* ---------- ground ---------- */
  // ITU-R P.527-3 Fig. 1: relative permittivity (flat below about 1 GHz) and conductivity (S/m) against frequency (MHz), read by eye.
  // A sea water (average salinity, 20 C), B wet ground, D medium dry ground, E very dry ground. Permittivity falls above a few GHz on the
  // graph (sea water above about 2 GHz); we hold it constant (ours), which matters little at the grazing angles where ground gain happens.
  const GROUNDS = {
    wet: { name: 'Wet ground', curve: 'B', er: 30, sig: [[10, 0.01], [30, 0.01], [100, 0.016], [222, 0.028], [432, 0.055], [760, 0.11], [1296, 0.21], [2304, 0.46], [10400, 3.2]] },
    medium: { name: 'Medium dry ground', curve: 'D', er: 15, sig: [[10, 0.001], [30, 0.001], [100, 0.0019], [222, 0.004], [432, 0.01], [1000, 0.031], [2900, 0.17], [9600, 1.0]] },
    dry: { name: 'Very dry ground', curve: 'E', er: 3, sig: [[10, 1e-4], [540, 1e-4], [2900, 0.002], [9600, 0.04]] },
    sea: { name: 'Sea water', curve: 'A', er: 70, sig: [[10, 5], [1000, 5], [10400, 10]] },
  };
  function sigmaAt(g, fMHz) {
    const p = g.sig;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: every table is flat over its first segment and the two sides agree at the end points, so these tests change nothing
    if (fMHz <= p[0][0]) return p[0][1];
    // Stryker disable next-line EqualityOperator: at the last table frequency the interpolation returns the last value as well
    if (fMHz >= p[p.length - 1][0]) return p[p.length - 1][1];
    // Stryker disable next-line EqualityOperator: at a table frequency the two neighbouring segments agree
    let i = 1; while (p[i][0] < fMHz) i++;
    const [f0, s0] = p[i - 1], [f1, s1] = p[i];
    return s0 * Math.pow(s1 / s0, Math.log(fMHz / f0) / Math.log(f1 / f0));
  }
  // complex relative permittivity, eps_r - j 60 lambda sigma
  const epsC = (g, fMHz) => cx(g.er, -60 * lamM(fMHz) * sigmaAt(g, fMHz));
  // Fresnel reflection coefficients at grazing angle psi (degrees) for horizontal and vertical polarisation (radar convention:
  // both tend to -1 at grazing incidence; vertical has its Brewster minimum).
  function fresnel(fMHz, psiDeg, g) {
    const e = epsC(g, fMHz), s = Math.sin(psiDeg * D2R), c2 = Math.cos(psiDeg * D2R) ** 2, root = csqrt(sub(e, cx(c2)));
    const h = div(sub(cx(s), root), add(cx(s), root)), es = mul(e, cx(s)), v = div(sub(es, root), add(es, root));
    return { h, v };
  }
  // Polarisation key: 'h' fixed horizontal, 'v' fixed vertical, 'adj' rotatable or dual-polarised (treated as horizontal for the ground: ours),
  // 'c' circular (co-polar coefficient (Gh + Gv)/2: ours, standard decomposition)
  function gammaFor(pol, fr) { return pol === 'v' ? fr.v : pol === 'c' ? cx((fr.h.re + fr.v.re) / 2, (fr.h.im + fr.v.im) / 2) : fr.h; }
  const ROUGH_K = 8;          // Ament factor exp(-8 (pi s sin psi / lambda)^2)
  const roughFactor = (fMHz, psiDeg, sM) => Math.exp(-ROUGH_K * (Math.PI * (sM || 0) * Math.sin(psiDeg * D2R) / lamM(fMHz)) ** 2);
  // Gaussian beam power pattern relative to the peak, floored at -30 dB (ours: real sidelobes do not keep falling)
  const PATTERN_FLOOR_DB = -30;
  const beamRel = (offDeg, hpbw) => Math.max(10 ** (PATTERN_FLOOR_DB / 10), Math.exp(-4 * LN2 * (offDeg / hpbw) ** 2));
  // first ground-gain lobe (flat ground, perfect reflection): sin(psi) = lambda / (4 h)
  // Stryker disable next-line EqualityOperator: at x = 1 the arcsine is exactly 90 degrees as well
  const firstLobeDeg = (fMHz, hM) => { const x = lamM(fMHz) / (4 * hM); return x >= 1 ? 90 : Math.asin(x) * R2D; };
  /* Two-ray ground reflection for an antenna hM above flat ground, Moon at apparent elevation el, beam (HPBW) pointed at aimEl (default:
   * at the Moon). Field factor F = 1 + rho * D * Gamma * exp(-j 4 pi h sin(el) / lambda); one-way power factor |F|^2 in dB.
   * D: amplitude ratio of the antenna pattern toward the reflection point (el + aim below boresight) to the direct ray.
   * Flat Earth and no divergence factor (ours): fine for the antenna heights and angles of an amateur station. */
  function groundGain(o) {
    const f = o.f, el = o.el, h = o.hM, g = GROUNDS[o.ground];
    if (!g || !(h > 0) || !(el > 0) || !(o.beam > 0)) return null;
    const aim = o.aimEl === undefined ? el : o.aimEl, fr = fresnel(f, el, g), G = gammaFor(o.pol, fr), rho = roughFactor(f, el, o.roughM);
    const D = Math.sqrt(beamRel(el + aim, o.beam) / beamRel(Math.abs(el - aim), o.beam));
    const ph = 4 * Math.PI * h * Math.sin(el * D2R) / lamM(f), refl = mul(G, cx(rho * D * Math.cos(ph), -rho * D * Math.sin(ph)));
    const F = add(cx(1), refl), db = 20 * Math.log10(Math.max(1e-3, cabs(F)));
    return { db, gammaAbs: cabs(G), rho, D, lobeDeg: firstLobeDeg(f, h), reflKm: h / Math.tan(el * D2R) / 1000 };
  }
  /* Extra noise from the part of the main beam that looks below the horizon (ours): fraction w of a Gaussian beam centred at aimEl that
   * falls below 0 deg (the elevation cut of the beam is a normal distribution with sigma = HPBW / 2.355), seeing ground that emits
   * (1 - |Gamma|^2) * 290 K at the specular angle. The Handbook's sidelobe term (Table 30.8) stays as it is. */
  const T_GROUND = 290;
  function groundNoiseK(o) {
    const g = GROUNDS[o.ground]; if (!g || !(o.beam > 0)) return 0;
    const aim = o.aimEl === undefined ? Math.max(0, o.el) : o.aimEl, sd = o.beam / 2.3548, w = 0.5 * erfc(aim / (sd * Math.SQRT2));
    const ga = cabs(gammaFor(o.pol, fresnel(o.f, Math.max(0.1, o.el), g)));
    return w * (1 - ga * ga) * T_GROUND;
  }
  function erfc(x) {          // Numerical Recipes erfcc (fractional error < 1.2e-7)
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223
      + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }

  const api = { GROUNDS, sigmaAt, epsC, fresnel, gammaFor, roughFactor, ROUGH_K, beamRel, PATTERN_FLOOR_DB, firstLobeDeg, groundGain, groundNoiseK, T_GROUND, erfc };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GroundProp = api;
})(globalThis);   // globalThis is window in a browser
