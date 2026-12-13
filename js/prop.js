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
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const need = (name, file) => ((typeof module !== 'undefined' && module.exports) ? require('./' + file + '.js') : root[name]);
  // Stryker disable next-line StringLiteral: the global names are only used in the browser
  const G = need('GroundProp', 'groundprop'), Rn = need('RainProp', 'rainprop'), LN2 = Math.LN2;
  /* ---------- pointing ---------- */
  // Gaussian beam: loss (dB) = 10 log10(e) * 4 ln2 * (err / HPBW)^2 = 12.04 (err/HPBW)^2 per antenna; 3.01 dB at half the beamwidth
  const POINT_K = 40 * LN2 / Math.LN10;
  // Stryker disable next-line EqualityOperator: for an error of exactly 0 the formula also gives 0
  const pointingLossDb = (errDeg, hpbw) => (errDeg > 0 && hpbw > 0) ? POINT_K * (errDeg / hpbw) ** 2 : 0;

  /* ---------- fading ---------- */
  // Libration fading is Rayleigh (the echo is the sum of many scatterers). Averaging over time T with an echo of equivalent width B gives
  // about N = 1 + B T independent looks (ours); the averaged power is then Gamma-distributed with shape N and mean 1. Fade allowance =
  // the level the averaged power exceeds with probability p (default 90 %), in dB below the mean.
  const TOL = 1e-12, TINY = 1e-300, MAX_TERMS = 1000;
  // The two loops below stop when the next term is below TOL (relative). Stopping later changes the result by less than TOL, and the
  // cap is never reached for the shapes and times used here, so the mutants of these limits are listed as equivalent.
  function gammaSeries(a, x) {
    let ap = a, sum = 1 / a, del = sum;
    // Stryker disable next-line EqualityOperator: the cap is never reached
    for (let n = 0; n < MAX_TERMS; n++) {
      ap++; del *= x / ap; sum += del;
      // Stryker disable next-line all: stopping rule only; later terms change the result by less than TOL
      if (Math.abs(del) < Math.abs(sum) * TOL) break;
    }
    return sum;
  }
  function gammaFraction(a, x) {
    let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
    // Stryker disable next-line EqualityOperator: the cap is never reached
    for (let i = 1; i < MAX_TERMS; i++) {
      const an = -i * (i - a);
      b += 2; d = an * d + b;
      // Stryker disable next-line all: guard against an exact zero (Numerical Recipes); not reached for the inputs used here
      if (Math.abs(d) < TINY) d = TINY;
      c = b + an / c;
      // Stryker disable next-line all: guard against an exact zero (Numerical Recipes); not reached for the inputs used here
      if (Math.abs(c) < TINY) c = TINY;
      d = 1 / d;
      const del = d * c; h *= del;
      // Stryker disable next-line all: stopping rule only; later terms change the result by less than TOL
      if (Math.abs(del - 1) < TOL) break;
    }
    return h;
  }
  function gammaP(a, x) {                // regularised lower incomplete gamma (Numerical Recipes gser / gcf)
    if (x <= 0) return 0;
    const gl = lgamma(a), pre = Math.exp(-x + a * Math.log(x) - gl);
    return x < a + 1 ? gammaSeries(a, x) * pre : 1 - pre * gammaFraction(a, x);
  }
  function lgamma(z) {                    // Lanczos
    const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
      12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    // Stryker disable next-line ConditionalExpression: without the reflection the series is still right to better than 1e-10 for shapes above 0, below the rounding of the snapshots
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
  const api = Object.assign({}, G, Rn, { GROUND_OPEN_DEG, RAIN_H_DEFAULT, defaultPol, POINT_K, pointingLossDb, gammaP, fadeAllowanceDb, looks, polMismatch, fold });
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Prop = api;
})(globalThis);   // globalThis is window in a browser
