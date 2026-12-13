/* Atmospheric gas absorption and the noise it adds: Recommendation ITU-R P.676-8 (10/2009), Annex 2, "Approximate estimation of
 * gaseous attenuation in the frequency range 1-350 GHz" (https://www.itu.int/rec/R-REC-P.676-8-200910-S/en), equations read from the PDF:
 *   specific attenuation of dry air (22a-22u) and water vapour (23a-23d), equivalent heights (25a-25e, 26a-26b), zenith attenuation (27),
 *   cosecant law for elevations of 5 to 90 deg (28), and for 0 to 5 deg the inclined-path formula (33-35).
 * Ours (labelled "Our assumption" on data.html):
 *   - reference atmosphere: 1013 hPa, 15 C, water-vapour density 7.5 g/m3, the conditions of the Recommendation's own Figures 5 and 6;
 *   - below 5 deg the Recommendation says to use Annex 1 (line-by-line, not implemented); we use equation (33) with the upper station at
 *     infinity (Earth-space), which is outside its stated validity (both ends below 10 km), and is continuous with (28) at 5 deg within a few %;
 *   - noise: T = Tm (1 - 10^(-A/10)) with mean radiating temperature Tm = 275 K;
 *   - below 1 GHz (outside Annex 2) we return 0: the ARRL Handbook calls tropospheric loss negligible at VHF and UHF. */
(function (root) {
  'use strict';
  const REF = { p: 1013, t: 15, rho: 7.5 }, TM = 275, RE = 8500;   // RE: effective Earth radius, km (the Recommendation's suggested 8500 km)
  const phi = (rp, rt, a, b, c, d) => Math.pow(rp, a) * Math.pow(rt, b) * Math.exp(c * (1 - rp) + d * (1 - rt));   // (22u)
  // dry air, dB/km (22a-22f)
  function gammaO(f, p, t) {
    const rp = p / 1013, rt = 288 / (273 + t);
    const x1 = phi(rp, rt, 0.0717, -1.8132, 0.0156, -1.6515), x2 = phi(rp, rt, 0.5146, -4.6368, -0.1921, -5.7416), x3 = phi(rp, rt, 0.3414, -6.5851, 0.2130, -8.5854);
    const x4 = phi(rp, rt, -0.0112, 0.0092, -0.1033, -0.0009), x5 = phi(rp, rt, 0.2705, -2.7192, -0.3016, -4.1033), x6 = phi(rp, rt, 0.2445, -5.9191, 0.0422, -8.0719);
    const x7 = phi(rp, rt, -0.1833, 6.5589, -0.2402, 6.131);
    const g54 = 2.192 * phi(rp, rt, 1.8286, -1.9487, 0.4051, -2.8509), g58 = 12.59 * phi(rp, rt, 1.0045, 3.5610, 0.1588, 1.2834), g60 = 15.0 * phi(rp, rt, 0.9003, 4.1335, 0.0427, 1.6088);
    const g62 = 14.28 * phi(rp, rt, 0.9886, 3.4176, 0.1827, 1.3429), g64 = 6.819 * phi(rp, rt, 1.4320, 0.6258, 0.3177, -0.5914), g66 = 1.908 * phi(rp, rt, 2.0717, -4.1404, 0.4910, -4.8718);
    const dlt = -0.00306 * phi(rp, rt, 3.211, -14.94, 1.583, -16.37), L = Math.log;
    if (f <= 54) return (7.2 * rt ** 2.8 / (f * f + 0.34 * rp * rp * rt ** 1.6) + 0.62 * x3 / ((54 - f) ** (1.16 * x1) + 0.83 * x2)) * f * f * rp * rp * 1e-3;
    // Stryker disable next-line EqualityOperator: at 60 GHz this formula and the next one both give g60
    if (f <= 60) return Math.exp(L(g54) / 24 * (f - 58) * (f - 60) - L(g58) / 8 * (f - 54) * (f - 60) + L(g60) / 12 * (f - 54) * (f - 58));
    // Stryker disable next-line EqualityOperator: at 62 GHz this formula and the next one both give g62
    if (f <= 62) return g60 + (g62 - g60) * (f - 60) / 2;
    if (f <= 66) return Math.exp(L(g62) / 8 * (f - 64) * (f - 66) - L(g64) / 4 * (f - 62) * (f - 66) + L(g66) / 8 * (f - 62) * (f - 64));
    if (f <= 120) return (3.02e-4 * rt ** 3.5 + 0.283 * rt ** 3.8 / ((f - 118.75) ** 2 + 2.91 * rp * rp * rt ** 1.6)
      + 0.502 * x6 * (1 - 0.0163 * x7 * (f - 66)) / ((f - 66) ** (1.4346 * x4) + 1.15 * x5)) * f * f * rp * rp * 1e-3;
    return (3.02e-4 / (1 + 1.9e-5 * f ** 1.5) + 0.283 * rt ** 0.3 / ((f - 118.75) ** 2 + 2.91 * rp * rp * rt ** 1.6)) * f * f * rp * rp * rt ** 3.5 * 1e-3 + dlt;
  }
  // water vapour, dB/km (23a-23d)
  function gammaW(f, p, t, rho) {
    const rp = p / 1013, rt = 288 / (273 + t), e1 = 0.955 * rp * rt ** 0.68 + 0.006 * rho, e2 = 0.735 * rp * rt ** 0.5 + 0.0353 * rt ** 4 * rho;
    const g = fi => 1 + ((f - fi) / (f + fi)) ** 2, E = Math.exp;
    const s = 3.98 * e1 * E(2.23 * (1 - rt)) / ((f - 22.235) ** 2 + 9.42 * e1 * e1) * g(22) + 11.96 * e1 * E(0.7 * (1 - rt)) / ((f - 183.31) ** 2 + 11.14 * e1 * e1)
      + 0.081 * e1 * E(6.44 * (1 - rt)) / ((f - 321.226) ** 2 + 6.29 * e1 * e1) + 3.66 * e1 * E(1.6 * (1 - rt)) / ((f - 325.153) ** 2 + 9.22 * e1 * e1)
      + 25.37 * e1 * E(1.09 * (1 - rt)) / (f - 380) ** 2 + 17.4 * e1 * E(1.46 * (1 - rt)) / (f - 448) ** 2
      + 844.6 * e1 * E(0.17 * (1 - rt)) / (f - 557) ** 2 * g(557) + 290 * e1 * E(0.41 * (1 - rt)) / (f - 752) ** 2 * g(752)
      + 8.3328e4 * e2 * E(0.99 * (1 - rt)) / (f - 1780) ** 2 * g(1780);
    return s * f * f * rt ** 2.5 * rho * 1e-4;
  }
  // equivalent heights, km (25a-25e, 26a-26b)
  function heightO(f, p) {
    const rp = p / 1013, t1 = 4.64 / (1 + 0.066 * rp ** -2.3) * Math.exp(-(((f - 59.7) / (2.87 + 12.4 * Math.exp(-7.9 * rp))) ** 2));
    const t2 = 0.14 * Math.exp(2.12 * rp) / ((f - 118.75) ** 2 + 0.031 * Math.exp(2.2 * rp));
    const t3 = 0.0114 / (1 + 0.14 * rp ** -2.6) * f * (-0.0247 + 0.0001 * f + 1.61e-6 * f * f) / (1 - 0.0169 * f + 4.1e-5 * f * f + 3.2e-7 * f ** 3);
    let h = 6.1 / (1 + 0.17 * rp ** -1.1) * (1 + t1 + t2 + t3);
    // Stryker disable next-line EqualityOperator: the cap is never the smaller value near 70 GHz, so the limit itself makes no difference
    if (f < 70) h = Math.min(h, 10.7 * rp ** 0.3);
    return h;
  }
  function heightW(f, p) {
    const s = 1.013 / (1 + Math.exp(-8.6 * (p / 1013 - 0.57)));
    return 1.66 * (1 + 1.39 * s / ((f - 22.235) ** 2 + 2.56 * s) + 3.37 * s / ((f - 183.31) ** 2 + 4.69 * s) + 1.58 * s / ((f - 325.1) ** 2 + 2.89 * s));
  }
  const inRange = fGHz => fGHz >= 1 && fGHz <= 350;
  // zenith attenuation, dB (27)
  function zenithDb(fMHz, o) {
    const c = Object.assign({}, REF, o), f = fMHz / 1000; if (!inRange(f)) return 0;
    return gammaO(f, c.p, c.t) * heightO(f, c.p) + gammaW(f, c.p, c.t, c.rho) * heightW(f, c.p);
  }
  // attenuation along the path to a source at elevation elDeg, dB (one way through the atmosphere)
  function slantDb(fMHz, elDeg, o) {
    const c = Object.assign({}, REF, o), f = fMHz / 1000; if (!inRange(f) || !(elDeg > -1)) return 0;
    const go = gammaO(f, c.p, c.t), gw = gammaW(f, c.p, c.t, c.rho), ho = heightO(f, c.p), hw = heightW(f, c.p), el = Math.max(0, elDeg);
    if (el >= 5) return (go * ho + gw * hw) / Math.sin(el * Math.PI / 180);                               // (28)
    const F = x => 1 / (0.661 * x + 0.339 * Math.sqrt(x * x + 5.51)), e = el * Math.PI / 180, tn = Math.tan(e), cs = Math.cos(e);   // (34), (35b,c)
    return go * Math.sqrt(ho) * Math.sqrt(RE) * F(tn * Math.sqrt(RE / ho)) / cs + gw * Math.sqrt(hw) * Math.sqrt(RE) * F(tn * Math.sqrt(RE / hw)) / cs;   // (33), h1 = 0, h2 -> infinity
  }
  // noise temperature the atmosphere adds looking at elevation elDeg, K
  const noiseK = (fMHz, elDeg, o) => TM * (1 - Math.pow(10, -slantDb(fMHz, elDeg, o) / 10));
  const api = { REF, TM, gammaO, gammaW, heightO, heightW, zenithDb, slantDb, noiseK };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Atmos = api;
})(globalThis);   // globalThis is window in a browser
