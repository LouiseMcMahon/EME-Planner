/* Propagation extras for the link budget: ground reflection ("ground gain") and ground noise, rain and cloud on the slant path,
 * fading of the libration-spread echo, pointing error, and how spatial polarisation offset and Faraday rotation combine.
 * Sources (see data.html, sections 4 and 4b):
 *  - Ground electrical constants: ITU-R P.527-3 (1992), Fig. 1, read by eye from the graph (about +-30 % in conductivity).
 *  - Reflection from flat ground: the Fresnel equations with complex permittivity eps = eps_r - j 60 lambda sigma (P.527 notation).
 *  - Roughness: the Ament / Beckmann-Kirchhoff specular factor exp(-8 (pi s sin(psi) / lambda)^2), s = rms height (published method;
 *    we did not find it in an ITU-R text).
 *  - Rain: ITU-R P.838-3 specific attenuation gamma = k R^alpha, coefficients and equations (2)-(5) of that Recommendation.
 *  - Cloud: ITU-R P.840-9 equations (2)-(10) and the instantaneous slant-path method of section 3.1 (equations 11-12).
 *  - Everything else here (two-ray geometry with the antenna pointed at the Moon, Gaussian beam pattern with a -30 dB floor, uniform rain
 *    below a rain height, Rayleigh fading statistics, the -12 (e/HPBW)^2 pointing loss of a Gaussian beam) is OUR model. */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, LN2 = Math.LN2;
  const lamM = fMHz => 299.792458 / fMHz;

  /* ---------- complex helpers ---------- */
  const cx = (re, im) => ({ re, im: im || 0 });
  const add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im);
  const mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
  const div = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
  const csqrt = a => { const r = Math.hypot(a.re, a.im), re = Math.sqrt((r + a.re) / 2), im = Math.sqrt(Math.max(0, (r - a.re) / 2)); return cx(re, a.im < 0 ? -im : im); };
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
    const p = g.sig; if (fMHz <= p[0][0]) return p[0][1]; if (fMHz >= p[p.length - 1][0]) return p[p.length - 1][1];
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
    const H = hTopKm - hsKm; if (!(H > 0)) return 0;
    const r = RE_EFF + hsKm, s = Math.sin(Math.max(0, elDeg) * D2R);
    return Math.sqrt(r * r * s * s + 2 * r * H + H * H) - r * s;
  }
  // rain attenuation one way (dB): uniform rain rate R (mm/h) from the station up to the rain height (ours: no path reduction factor)
  function rainDb(fMHz, R, elDeg, pol, hRainKm, hsKm) {
    if (!(R > 0) || fMHz < 1000) return 0;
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
  function cloudDb(fMHz, Lmm, elDeg) { if (!(Lmm > 0) || fMHz < 1000) return 0; return cloudKL(fMHz / 1000) * Lmm / Math.sin(Math.max(5, elDeg) * D2R); }
  // noise from an absorbing layer at mean temperature Tm: T = Tm (1 - 10^(-A/10)) (same 275 K as js/atmos.js)
  const T_MEDIUM = 275;
  const absorbNoiseK = aDb => T_MEDIUM * (1 - 10 ** (-aDb / 10));

  /* ---------- pointing ---------- */
  // Gaussian beam: loss (dB) = 10 log10(e) * 4 ln2 * (err / HPBW)^2 = 12.04 (err/HPBW)^2 per antenna; 3.01 dB at half the beamwidth
  const POINT_K = 40 * LN2 / Math.LN10;
  const pointingLossDb = (errDeg, hpbw) => (errDeg > 0 && hpbw > 0) ? POINT_K * (errDeg / hpbw) ** 2 : 0;

  /* ---------- fading ---------- */
  // Libration fading is Rayleigh (the echo is the sum of many scatterers). Averaging over time T with an echo of equivalent width B gives
  // about N = 1 + B T independent looks (ours); the averaged power is then Gamma-distributed with shape N and mean 1. Fade allowance =
  // the level the averaged power exceeds with probability p (default 90 %), in dB below the mean.
  function gammaP(a, x) {                // regularised lower incomplete gamma (Numerical Recipes gser / gcf)
    if (x <= 0) return 0; const gl = lgamma(a);
    if (x < a + 1) { let ap = a, sum = 1 / a, del = sum;
      for (let n = 0; n < 1000; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-12) break; } return sum * Math.exp(-x + a * Math.log(x) - gl); }
    let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
    for (let i = 1; i < 1000; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b
      + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-12) break; }
    return 1 - Math.exp(-x + a * Math.log(x) - gl) * h;
  }
  function lgamma(z) {                    // Lanczos
    const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
      12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
    z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i); const t = z + g + 0.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }
  function fadeAllowanceDb(N, p) {
    const q = 1 - (p === undefined ? 0.9 : p), n = Math.max(1, N);
    let lo = 0, hi = 1;                   // averaged power X ~ Gamma(n, 1/n): find x with P(X < x) = q
    for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (gammaP(n, n * mid) < q) lo = mid; else hi = mid; }
    return -10 * Math.log10((lo + hi) / 2);
  }
  const looks = (widthHz, seconds) => 1 + Math.max(0, widthHz) * Math.max(0, seconds);

  /* ---------- polarisation: spatial offset with Faraday rotation ---------- */
  /* Handbook 30.11.1: the spatial offset changes sign with direction, Faraday rotation does not, "the net polarization shift from A to C is
   * thetaF + thetaS, while that from C to A is thetaF - thetaS". With angles measured right-handed about the Earth-to-Moon direction
   * (Link.spatialOffsetDeg gives the partner's reference minus yours, delta; Faraday.rotation gives each end's rotation in that sense, ours,
   * derived from the sign of the cold-plasma rotation, not checked against a measurement): you -> partner = F - delta, partner -> you =
   * F + delta, your own echo = 2 * F(you), with F = F(you) + F(partner). Returned in degrees, folded to (-90, 90]. */
  const fold = d => { d = ((d % 180) + 180) % 180; return d > 90 ? d - 180 : d; };
  function polMismatch(deltaDeg, farMe, farPartner) {
    const F = (farMe || 0) + (farPartner || 0);
    return { toPartner: fold(F - deltaDeg), fromPartner: fold(F + deltaDeg), echo: fold(2 * (farMe || 0)) };
  }

  // A low Moon gets ground reflection only where the obstruction profile toward it is this low or lower (ours): the reflection point is
  // tens to hundreds of metres out, and anything standing in that direction breaks it up.
  const GROUND_OPEN_DEG = 1;
  const RAIN_H_DEFAULT = 3;   // km, rain height when you do not enter one (ours; ITU-R P.839-4 gives a world map we do not include)
  // Default polarisation: fixed linear horizontal below 1296 MHz, circular from 1296 MHz (ARRL Handbook 2010, 30.10: transmitting RHC and
  // receiving LHC "has become the standard for EME at 1296 and 2304 MHz, and will probably become the standard on higher bands")
  const defaultPol = fMHz => fMHz >= 1296 ? 'c' : 'h';
  const api = { GROUND_OPEN_DEG, RAIN_H_DEFAULT, defaultPol, GROUNDS, sigmaAt, epsC, fresnel, gammaFor, roughFactor, ROUGH_K, beamRel,
    PATTERN_FLOOR_DB, firstLobeDeg, groundGain, groundNoiseK, T_GROUND, erfc,
    P838, rainCoeffs, rainKAlpha, tauFor, RE_EFF, slantKm, rainDb, cloudKl, cloudKL, P840_A, cloudDb, T_MEDIUM, absorbNoiseK,
    POINT_K, pointingLossDb, gammaP, fadeAllowanceDb, looks, polMismatch, fold };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Prop = api;
})(typeof window !== 'undefined' ? window : globalThis);
