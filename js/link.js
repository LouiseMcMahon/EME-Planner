/* EME link budget: can a QSO happen at all? Method and tables are from the ARRL Handbook 2010, chapter 30 "Space
 * Communications", section 30.9-30.10 (as hosted at https://wsjt.sourceforge.io/Hbk_2010_Ch30_EME.pdf): equations (1)-(11),
 * Table 30.7 (isotropic path loss), Table 30.8 (typical noise temperatures), Table 30.9 (typical antennas and power for CW).
 * Where a number is ours rather than the Handbook's it is marked "ours" below and on data.html. */
(function (root) {
  'use strict';
  const Atmos = (typeof require !== 'undefined') ? require('./atmos.js') : root.Atmos;
  const R = 1.738e6, D_MEAN = 3.844e8, ETA = 0.065, K = 1.38e-23;   // Handbook eq (2) inputs
  // Whole-disk lunar brightness temperature. Measured disk averages: 233 K at 178 MHz (Baldwin 1961) and 232.7 K at 1.4 GHz (Zhang et al. 2012,
  // RAA 12, 1297, read; it lists 225-250 K from four other L-band measurements). The Handbook (30.10.1) says "around 210 K" without a source.
  const T_MOON = 230;
  const MOON_R_KM = 1738;                                          // Moon radius used for its apparent size (Kiel/Koeppen page says 1738 km; the Handbook uses 1.738e6 m)
  // Table 30.7: average two-way EME path loss, isotropic antennas, dB
  const TABLE_LOSS = { 50: 242.9, 144: 252.1, 222: 255.8, 432: 261.6, 902: 268.0, 1296: 271.2, 2304: 276.2, 3456: 279.7, 5760: 284.1, 10368: 289.2, 24048: 293.5 };
  // Table 30.8: typical contributions to system noise temperature (K). cmb, atm, moon, gal, side, ta, tr, ts
  const NOISE = {
    50: { cmb: 3, atm: 0, moon: 0, gal: 2400, side: 1100, ta: 3500, tr: 50, ts: 3500 }, 144: { cmb: 3, atm: 0, moon: 0, gal: 160, side: 100, ta: 260, tr: 50, ts: 310 },
    222: { cmb: 3, atm: 0, moon: 0, gal: 50, side: 50, ta: 100, tr: 50, ts: 150 }, 432: { cmb: 3, atm: 0, moon: 0, gal: 9, side: 33, ta: 45, tr: 40, ts: 85 },
    902: { cmb: 3, atm: 0, moon: 1, gal: 1, side: 30, ta: 35, tr: 35, ts: 70 }, 1296: { cmb: 3, atm: 0, moon: 2, gal: 0, side: 30, ta: 35, tr: 35, ts: 70 },
    2304: { cmb: 3, atm: 0, moon: 4, gal: 0, side: 30, ta: 37, tr: 40, ts: 77 }, 3456: { cmb: 3, atm: 1, moon: 5, gal: 0, side: 30, ta: 40, tr: 50, ts: 90 },
    5760: { cmb: 3, atm: 3, moon: 13, gal: 0, side: 30, ta: 50, tr: 60, ts: 110 }, 10368: { cmb: 3, atm: 10, moon: 42, gal: 0, side: 30, ta: 85, tr: 75, ts: 160 },
    24048: { cmb: 3, atm: 70, moon: 170, gal: 0, side: 36, ta: 260, tr: 100, ts: 360 },
    // OURS, not in the Handbook (flag ours: true). 70 MHz: galactic from the 50 MHz row scaled by the sky spectral index (2.6), sidelobes interpolated
    // log-log between the 50 and 144 MHz rows, receiver as at 50 and 144. 47 and 77 GHz: atmosphere from ITU-R P.676 (js/atmos.js) at 30 deg elevation,
    // Moon filling a 2.4 m dish beam (T_MOON), sidelobes as the Handbook's 24 GHz row, receiver from an LNA noise figure of 3.5 dB at 47 GHz
    // (a commercial 47-50 GHz waveguide LNA listing, search result only) and 5 dB at 77 GHz (our guess). Totals are computed below.
    70: { cmb: 3, atm: 0, moon: 0, gal: 993, side: 509, tr: 50, ours: true },
    47088: { cmb: 3, atm: 'p676', moon: 230, gal: 0, side: 36, tr: 360, ours: true },
    77184: { cmb: 3, atm: 'p676', moon: 230, gal: 0, side: 36, tr: 627, ours: true },
  };
  for (const [f, r] of Object.entries(NOISE)) if (r.ours) { if (r.atm === 'p676') r.atm = Math.round(Atmos.noiseK(+f, 30)); r.ta = r.cmb
    + r.atm + r.moon + r.gal + r.side; r.ts = r.ta + r.tr; }
  // Table 30.9: typical antenna and CW power for SNR 3 dB in 50 Hz. gain dBi, half-power beamwidth deg, power W
  const BASE = {
    50: { ant: '4 x 12 m Yagi', gain: 19.7, hpbw: 18.8, pw: 1200 }, 144: { ant: '4 x 6 m Yagi', gain: 21.0, hpbw: 15.4, pw: 500 },
      432: { ant: '4 x 6 m Yagi', gain: 25.0, hpbw: 10.5, pw: 250 },
    1296: { ant: '3 m dish', gain: 29.5, hpbw: 5.5, pw: 160 }, 2304: { ant: '3 m dish', gain: 34.5, hpbw: 3.1, pw: 60 }, 3456: { ant: '2 m dish', gain: 34.8, hpbw: 3.0, pw: 120 },
    5760: { ant: '2 m dish', gain: 39.2, hpbw: 1.8, pw: 60 }, 10368: { ant: '2 m dish', gain: 44.3, hpbw: 1.0, pw: 25 },
    // Not in Table 30.9. From W5LUA's 2021 EME talk for the North Texas Microwave Society (https://www.ntms.org/files/Mar2021/Collins_Radio_Club_W5LUA_EME.pdf):
    // 222: W5ZN's two 16-element K1FO Yagis and 500 W; 902: "3m Dish ... 150/300/600 watt" (we take 300 W); 24 GHz: "1.8m 2.4m offset fed dish and
    // 20 watts"; 47 GHz: "1.8 or 2.4 M offset fed dish ... and 30 watts minimum"; 77 GHz: RW3BP's 2.4 m dish and 100 W, whose echoes were copied
    // but no contact was completed (and US stations are limited to 316 mW EIRP there). Dish gain and beamwidth: eq (11) and 70 lambda/D (ours, as
    // checked against Table 30.9). 222 MHz gain: about 16 dBi per 16-element Yagi (modelled values of similar designs, search results only) plus 2.5 dB
    // for two (ours); beamwidth from gain using the Yagi rows of Table 30.9 (ours). 70 MHz: no published typical station found (src: 'none').
    222: { ant: '2 x 16-element Yagi', gain: 18.5, hpbw: 21.4, pw: 500, src: 'w5lua' },
    902: { ant: '3 m dish', dish: 3, pw: 300, src: 'w5lua' }, 24048: { ant: '2.4 m dish', dish: 2.4, pw: 20, src: 'w5lua' },
    47088: { ant: '2.4 m dish', dish: 2.4, pw: 30, src: 'w5lua' }, 77184: { ant: '2.4 m dish', dish: 2.4, pw: 100, src: 'w5lua' },
  };
  for (const [f, r] of Object.entries(BASE)) if (r.dish) { r.gain = Math.round(10 * (20 * Math.log10(r.dish / (299.792458 / f)) + 7.3)) / 10;
    r.hpbw = Math.round(100 * 70 * (299.792458 / f) / r.dish) / 100; }
  // Detection thresholds. CW: Handbook "SNR = 3 dB and B = 50 Hz ... a good human operator copying a marginal CW signal".
  // JT65A: Handbook says digital contacts can be made "some 10 dB below those required for CW" and gives the JT65A detection bandwidth as 2.7 Hz.
  // The SNR in 2.7 Hz below is OUR derivation from those two statements (same signal-to-noise-density minus 10 dB).
  // txS: how long one decode integrates, used for the fading allowance (CW: 1 s, ours, roughly what a listener integrates).
  const CW = { id: 'cw', name: 'CW (marginal copy)', bw: 50, snr: 3, txS: 1 };
  const JT65A = { id: 'jt65a', name: 'JT65A (Handbook)', bw: 2.7, snr: CW.snr + 10 * Math.log10(CW.bw) - 10 - 10 * Math.log10(2.7), txS: 46.8 };
  /* WSJT-X 2.7.0 User Guide (https://wsjt.sourceforge.io/wsjtx-doc/wsjtx-main-2.7.0.html): Table 7 gives each slow mode's S/N threshold in a
   * 2500 Hz reference bandwidth "above which the probability of decoding is 50% or higher" and its Tx duration; Table 8 gives JT4 and JT65
   * submode thresholds "when spreading is comparable to tone spacing"; section 18.2.7 and Table 9 give the Q65 tone spacings (submodes A-E
   * are 1, 2, 4, 8 and 16 times the symbol rate). OURS: the receiver window for echo spreading is one tone spacing, and the same Table 7
   * threshold is used for every Q65 submode of a period (the guide lists only submode A). Averaging, deep search and AP decoding, which the
   * guide says reach "several dB below" these thresholds, are not modelled. */
  const WSJT = (id, name, thr2500, spacing, txS) => ({ id, name, bw: +spacing.toFixed(3), snr: thr2500 + 10 * Math.log10(2500 / spacing), thr2500, txS, wsjt: true });
  const Q65 = [];
  for (const [per, thr, rate, txS, letters] of [[30, -24.8, 3.333, 25.5, 'ABCD'], [60, -27.6, 1.667, 51.0, 'ABCDE'], [120, -30.8, 0.75, 113.3, 'ABCDE']])
    [...letters].forEach((L, i) => Q65.push(WSJT('q65-' + per + L.toLowerCase(), 'Q65-' + per + L, thr, rate * 2 ** i, txS)));
  const JT_MORE = [WSJT('jt65b', 'JT65B', -25, 5.383, 46.8), WSJT('jt65c', 'JT65C', -25, 10.767, 46.8), WSJT('jt4f', 'JT4F', -18, 157.5, 47.1), WSJT('jt4g', 'JT4G', -17, 315.0, 47.1)];
  const MODES = [CW, JT65A].concat(JT_MORE, Q65, [{ id: 'custom', name: 'Custom', bw: 50, snr: 3, txS: 1 }]);
  // WSJT-X guide, "Tips for EME": "Q65-60A on 50 and 144 MHz, Q65-60B on 432 MHz, Q65-60C on 1296 MHz and 2.3 GHz, Q65-60D on 3.4 and
  // 5.7 GHz, Q65-60D or E on 10 GHz, and Q65-60E on 24 GHz and higher bands". 70, 222 and 902 MHz are not named there.
  const Q65_ADVICE = { 50: 'q65-60a', 144: 'q65-60a', 432: 'q65-60b', 1296: 'q65-60c', 2304: 'q65-60c', 2320: 'q65-60c', 3400: 'q65-60d',
    5760: 'q65-60d', 10368: 'q65-60d', 24048: 'q65-60e', 47088: 'q65-60e', 77184: 'q65-60e' };

  const log10 = Math.log10, lam = fMHz => 299.792458 / fMHz;
  // nearest Handbook band to a given frequency (by log distance), e.g. our 2320 -> 2304, 3400 -> 3456
  function nearestBand(f, tbl) { let best = null, bd = 1e9;
    for (const k of Object.keys(tbl || NOISE).map(Number)) { const d = Math.abs(Math.log(f / k)); if (d < bd) { bd = d; best = k; } } return best; }
  // eq (2): two-way isotropic path loss in dB (returned positive); d in km
  const pathLossDb = (fMHz, dKm) => { const l = lam(fMHz), d = (dKm || D_MEAN / 1000) * 1000; return -10 * log10(ETA * R * R * l * l / (64 * Math.PI * Math.PI * d ** 4)); };
  // eq (11): parabolic dish with 55 % efficiency
  const dishGainDb = (dM, fMHz) => 20 * log10(dM / lam(fMHz)) + 7.3;
  const trFromNf = nf => 290 * (10 ** (0.1 * nf) - 1);            // eq (8)
  const nfFromTr = tr => 10 * log10(1 + tr / 290);
  /* ---- The Sun as a noise source (replaces a hand-picked keep-out table) ----
   * Measured daily noon solar radio flux, NOAA SWPC (https://services.swpc.noaa.gov/text/solar_radio_flux.txt, stations Learmonth, San Vito,
   * Sag Hill, Penticton, Palehua), units 1e-22 W/m2/Hz (solar flux units). MEDIAN of every non-missing station value over 6-12 Dec 2026
   * (10.7 cm flux 111-137 sfu that week, so a moderately active Sun, not a quiet-Sun minimum). The Sun varies with the solar cycle and bursts. */
  const SUN_FLUX = { 245: 14, 410: 28, 610: 49, 1415: 78, 2695: 116, 4995: 159, 8800: 243, 15400: 538 };
  const SUN_FLUX_DATES = '6-12 Dec 2026';
  // log-log interpolation between the measured frequencies; below 245 MHz we extend the 245-410 slope (OUR ASSUMPTION: no measurement used)
  // Above 15.4 GHz (no NOAA station) we work in brightness temperature: the 15.4 GHz flux converted to a disk brightness temperature, then
  // log-log interpolation to the ALMA quiet-Sun disk-centre values of White et al. 2017 (Solar Physics 292, 88; arXiv:1705.04766, abstract read):
  // 7300 K at 3 mm and 5900 K at 1.3 mm. OURS: using a disk-centre temperature for the whole disk, and the solar disk solid angle below.
  const SUN_OMEGA = 6.8e-5;                                         // sr, the Sun's disk (radius about 16 arcmin)
  const SUN_TB_MM = [[299792.458 / 3, 7300], [299792.458 / 1.3, 5900]];
  const tbFromSfu = (sfu, fMHz) => sfu * 1e-22 * lam(fMHz) ** 2 / (2 * K * SUN_OMEGA), sfuFromTb = (tb, fMHz) => 2 * K * tb * SUN_OMEGA / lam(fMHz) ** 2 / 1e-22;
  function sunFluxSfu(fMHz) {
    if (fMHz > 15400) {
      const pts = [[15400, tbFromSfu(SUN_FLUX[15400], 15400)]].concat(SUN_TB_MM); let i = pts.findIndex(q => q[0] >= fMHz); if (i < 0) i = pts.length - 1; if (i < 1) i = 1;
      const [f0, t0] = pts[i - 1], [f1, t1] = pts[i], tb = t0 * Math.pow(fMHz / f0, Math.log(t1 / t0) / Math.log(f1 / f0)); return sfuFromTb(tb, fMHz);
    }
    const fs = Object.keys(SUN_FLUX).map(Number).sort((a, b) => a - b); let i = fs.findIndex(f => f >= fMHz); if (i < 0) i = fs.length - 1; if (i < 1) i = 1;
    const f0 = fs[i - 1], f1 = fs[i], a = Math.log(SUN_FLUX[f1] / SUN_FLUX[f0]) / Math.log(f1 / f0); return SUN_FLUX[f0] * Math.pow(fMHz / f0, a);
  }
  // Noise temperature the Sun adds in a Gaussian main beam (FWHM beamDeg) when it is sepDeg from the beam centre (point-source approximation,
  // fair for beams wider than about 1 deg; capped for narrower beams, below). Ta = S * lambda^2 / (2 k * solid angle), solid angle = 1.1331 * FWHM^2.
  function sunAntTemp(fMHz, beamDeg, sepDeg) {
    const th = beamDeg * Math.PI / 180, om = 1.1331 * th * th, l = lam(fMHz), S = sunFluxSfu(fMHz) * 1e-22;
    const point = S * l * l / (2 * K * om) * Math.exp(-4 * Math.LN2 * (sepDeg / beamDeg) ** 2);
    // A beam cannot see more than the Sun's own brightness temperature (a beam narrower than the Sun is filled by it: 24 GHz and up).
    // For a beam about twice the Sun's width (1 deg at 10 GHz) the point formula is about 10 % high, which errs toward a larger keep-out.
    return Math.min(point, tbFromSfu(sunFluxSfu(fMHz), fMHz));
  }
  // Separation at which the Sun's main-beam noise falls to the level that raises the system temperature by riseDb (default 0.5 dB).
  function sunKeepDeg(fMHz, beamDeg, tsysK, riseDb) {
    const allowed = tsysK * (10 ** (0.1 * (riseDb === undefined ? 0.5 : riseDb)) - 1), t0 = sunAntTemp(fMHz, beamDeg, 0);
    return t0 <= allowed ? 0 : beamDeg * Math.sqrt(Math.log(t0 / allowed) / (4 * Math.LN2));
  }
  // Default for a band: the Handbook's typical antenna beamwidth and typical total system temperature for that band unless a beamwidth is given
  function sunKeepDefault(fMHz, beamDeg) {
    const b = nearestBand(fMHz, BASE), n = nearestBand(fMHz, NOISE), beam = beamDeg > 0 ? beamDeg : BASE[b].hpbw;
    return Math.max(1, Math.round(sunKeepDeg(fMHz, beam, NOISE[n].ts)));
  }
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
  function systemTemp(o) {
    const near = NOISE[nearestBand(o.f)], atm = o.atm !== undefined ? o.atm : (o.el !== undefined && o.f >= 1000 && Atmos ? Atmos.noiseK(o.f, o.el) : near.atm),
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
    while (d > 90) d -= 180; while (d <= -90) d += 180;       // a linear polarisation has no arrow: fold to (-90, 90]
    return d;
  }
  // mismatch loss between two linear polarisations rotated by an angle (degrees): the Handbook-quoted physics is cos^2 in power. Capped at 40 dB.
  const polLossDb = deg => Math.min(40, -20 * log10(Math.max(1e-2, Math.abs(Math.cos(deg * Math.PI / 180)))));
  const api = { Q65_ADVICE, MOON_PHASE_FIT, moonPhaseAmp, moonTempK, spatialOffsetDeg, polLossDb, R, D_MEAN, ETA, K, T_MOON, TABLE_LOSS,
    NOISE, BASE, MODES, CW, JT65A, nearestBand, SUN_FLUX, SUN_FLUX_DATES, sunFluxSfu, SUN_TB_MM, sunAntTemp, sunKeepDeg, sunKeepDefault,
      pathLossDb, dishGainDb, trFromNf, nfFromTr, moonTemp, systemTemp, noiseDbw, rxPowerDbw, snrDb, reqPowerDbw, lam };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Link = api;
})(typeof window !== 'undefined' ? window : globalThis);
