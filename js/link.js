/* EME link budget: can a QSO happen at all? Method and tables are from the ARRL Handbook 2010, chapter 30 "Space
 * Communications", section 30.9-30.10 (as hosted at https://wsjt.sourceforge.io/Hbk_2010_Ch30_EME.pdf): equations (1)-(11),
 * Table 30.7 (isotropic path loss), Table 30.8 (typical noise temperatures), Table 30.9 (typical antennas and power for CW).
 * Where a number is ours rather than the Handbook's it is marked "ours" below and on data.html. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const need = (name, file) => ((typeof require !== 'undefined') ? require('./' + file + '.js') : root[name]);
  // Stryker disable next-line StringLiteral: the global names are only used in the browser; a wrong file name fails every test
  const Atmos = need('Atmos', 'atmos'), T = need('LinkTables', 'linktables'), W = need('WsjtModes', 'wsjtmodes'), Sun = need('SunNoise', 'sunnoise');
  const { R, D_MEAN, ETA, K, T_MOON, MOON_R_KM, NOISE, nearestBand } = T;
  const log10 = Math.log10, lam = fMHz => 299.792458 / fMHz;
  // eq (2): two-way isotropic path loss in dB (returned positive); d in km
  const pathLossDb = (fMHz, dKm) => { const l = lam(fMHz), d = (dKm || D_MEAN / 1000) * 1000; return -10 * log10(ETA * R * R * l * l / (64 * Math.PI * Math.PI * d ** 4)); };
  // eq (11): parabolic dish with 55 % efficiency
  const dishGainDb = (dM, fMHz) => 20 * log10(dM / lam(fMHz)) + 7.3;
  const trFromNf = nf => 290 * (10 ** (0.1 * nf) - 1);            // eq (8)
  const nfFromTr = tr => 10 * log10(1 + tr / 290);
  // how much of the beam the Moon fills (ours): apparent Moon diameter / beamwidth, squared, capped at 1; Moon at T_MOON
  // Whole-disk Moon brightness through the lunar month: T = T_MOON + T1 cos(phase - xi), phase in degrees after Full Moon.
  // T1 and xi are our least-squares fit to the whole-disk measurements collected on Koppen's "Lunar Radio Temperatures" page
  // (21 cm to 4 mm: Waak 1960, Alekseev et al. 1966, Akabane 1955, Plechkov 1967, Kislyakov 1962): T1 = 33.7 K * (lambda/cm)^-0.723,
  // xi = 35.8 + 4.2 ln(lambda/cm) deg. The lunation mean stays T_MOON (measured disk averages, above).
  const MOON_PHASE_FIT = { a: 33.7, b: -0.723, xi0: 35.8, xi1: 4.2 };
  function moonPhaseAmp(fMHz) { const lam = 29979.2458 / fMHz; return { t1: MOON_PHASE_FIT.a * lam ** MOON_PHASE_FIT.b, xi: MOON_PHASE_FIT.xi0 + MOON_PHASE_FIT.xi1 * Math.log(lam) }; }
  function moonTempK(fMHz, phaseAfterFullDeg) {
    if (!(fMHz > 0) || phaseAfterFullDeg === undefined || phaseAfterFullDeg === null) return T_MOON;
    const p = moonPhaseAmp(fMHz); return T_MOON + p.t1 * Math.cos((phaseAfterFullDeg - p.xi) * Math.PI / 180);
  }
  function moonTemp(beamDeg, dKm, tMoon) { const th = 2 * Math.atan(MOON_R_KM / (dKm || 384400)) * 180 / Math.PI;
    return !(beamDeg > 0) ? 0 : (tMoon || T_MOON) * Math.min(1, (th / beamDeg) ** 2); }
  // System temperature at the receiver terminals. Ta = sky (our Haslam-based map, includes CMB) + atmosphere (ITU-R P.676 at the Moon's elevation
  // when o.el is given and f >= 1 GHz, otherwise Table 30.8) + Moon + sidelobes/ground (user or Table 30.8);
  // receive feed-line loss (ours, standard formula): Ts = Ta/l + 290(1-1/l) + Tr
  function atmK(o, near) {
    if (o.atm !== undefined) return o.atm;
    if (o.el === undefined) return near.atm;
    // Stryker disable next-line ConditionalExpression,LogicalOperator: below 1 GHz Table 30.8 has no atmosphere term (0) and Atmos.noiseK gives 0 there too, so the test cannot change the result
    const model = o.f >= 1000 && Atmos;
    return model ? Atmos.noiseK(o.f, o.el) : near.atm;
  }
  function systemTemp(o) {
    const near = NOISE[nearestBand(o.f)], atm = atmK(o, near),
      side = o.side !== undefined ? o.side : near.side, moon = moonTemp(o.beam, o.dKm, moonTempK(o.f, o.moonPhase));
    const ta = o.skyK + atm + moon + side + (o.extraK || 0), l = 10 ** (0.1 * (o.rxLoss || 0)), tr = o.tr !== undefined ? o.tr : trFromNf(o.nf || 0);
    return { sky: o.skyK, atm, moon, side, extra: o.extraK || 0, ta, tr, l, ts: ta / l + 290 * (1 - 1 / l) + tr };
  }
  const noiseDbw = (ts, bw) => 10 * log10(K * ts * bw);               // eq (6)
  // received echo/partner signal power in dBW (eq 4): Pt + Gt + L + Gr, feed losses subtracted
  const rxPowerDbw = o => 10 * log10(o.pt) + o.gt - (o.txLoss || 0) - pathLossDb(o.f, o.dKm) + o.gr - (o.rxLoss || 0);
  // eq (5): SNR in dB in bandwidth bw
  const snrDb = (o, ts, bw) => rxPowerDbw(o) - noiseDbw(ts, bw);
  // eq (9): required transmitter power in dBW
  const reqPowerDbw = (snr, gt, gr, Ldb, ts, bw) => snr - gt - gr + Ldb + noiseDbw(ts, bw);
  /* Spatial polarisation offset (Handbook 30.11.1, Fig 30.68: "the spherical Earth creates spatial polarization offsets"). The Handbook describes the
   * effect but gives no formula. Ours: at each station take the local vertical (zenith) direction, project it onto the plane perpendicular to the
   * Moon's direction, and measure the angle between the two projections. Cross-checked in test/link-test.js against the difference of the two
   * stations' parallactic angles (Meeus, Astronomical Algorithms, ch. 14). Moon direction is geocentric (parallax ~1 deg ignored: ours).
   * mv: Moon position vector in the equatorial frame (any length); gmstDeg: Greenwich sidereal time in degrees. Returns degrees in (-90, 90]. */
  function spatialOffsetDeg(mv, gmstDeg, latA, lonA, latB, lonB) {
    const r = Math.PI / 180, n = Math.hypot(mv[0], mv[1], mv[2]), u = [mv[0] / n, mv[1] / n, mv[2] / n];
    const up = (lat, lon) => { const L = (gmstDeg + lon) * r, f = lat * r; return [Math.cos(f) * Math.cos(L), Math.cos(f) * Math.sin(L), Math.sin(f)]; };
    const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], cross = (x, y) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    const perp = v => { const k = dot(v, u); return [v[0] - k * u[0], v[1] - k * u[1], v[2] - k * u[2]]; };
    const a = perp(up(latA, lonA)), b = perp(up(latB, lonB));
    let d = Math.atan2(dot(cross(a, b), u), dot(a, b)) / r;
    // Stryker disable next-line EqualityOperator: d = 90 is moved to -90 here and back to 90 by the next line
    while (d > 90) d -= 180;
    while (d <= -90) d += 180;       // a linear polarisation has no arrow: fold to (-90, 90]
    return d;
  }
  // mismatch loss between two linear polarisations rotated by an angle (degrees): the Handbook-quoted physics is cos^2 in power. Capped at 40 dB.
  const polLossDb = deg => Math.min(40, -20 * log10(Math.max(1e-2, Math.abs(Math.cos(deg * Math.PI / 180)))));
  const api = Object.assign({}, T, W, Sun, { MOON_PHASE_FIT, moonPhaseAmp, moonTempK, spatialOffsetDeg, polLossDb,
    pathLossDb, dishGainDb, trFromNf, nfFromTr, moonTemp, systemTemp, noiseDbw, rxPowerDbw, snrDb, reqPowerDbw, lam });
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Link = api;
})(globalThis);   // globalThis is window in a browser
