/* SunNoise: the Sun as a noise source: measured solar flux, its antenna temperature and the keep-out angle that follows. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const T = (typeof require !== 'undefined') ? require('./linktables.js') : root.LinkTables;
  const { K, BASE, NOISE, nearestBand } = T, lam = fMHz => 299.792458 / fMHz;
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
    // Stryker disable next-line EqualityOperator: at exactly 15.4 GHz the brightness-temperature route returns the measured flux again
    if (fMHz > 15400) {
      // Stryker disable next-line EqualityOperator: at a table frequency either neighbouring segment gives the same temperature, and a first index below 0 only means past the end
      const pts = [[15400, tbFromSfu(SUN_FLUX[15400], 15400)]].concat(SUN_TB_MM); let i = pts.findIndex(q => q[0] >= fMHz); if (i < 0) i = pts.length - 1;
      const [f0, t0] = pts[i - 1], [f1, t1] = pts[i], tb = t0 * Math.pow(fMHz / f0, Math.log(t1 / t0) / Math.log(f1 / f0)); return sfuFromTb(tb, fMHz);
    }
    // Integer keys are listed in ascending order, and 15400 is the last of them, so a frequency up to it always finds a key at or above it.
    const fs = Object.keys(SUN_FLUX).map(Number); let i = fs.findIndex(f => f >= fMHz);
    // Stryker disable next-line EqualityOperator: a first index of 1 is left as it is
    if (i < 1) i = 1;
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
    // Stryker disable next-line EqualityOperator: at exactly the allowed level the formula gives 0 as well
    return t0 <= allowed ? 0 : beamDeg * Math.sqrt(Math.log(t0 / allowed) / (4 * Math.LN2));
  }
  // Default for a band: the Handbook's typical antenna beamwidth and typical total system temperature for that band unless a beamwidth is given
  function sunKeepDefault(fMHz, beamDeg) {
    const b = nearestBand(fMHz, BASE), n = nearestBand(fMHz, NOISE), beam = beamDeg > 0 ? beamDeg : BASE[b].hpbw;
    return Math.max(1, Math.round(sunKeepDeg(fMHz, beam, NOISE[n].ts)));
  }
  const api = { SUN_FLUX, SUN_FLUX_DATES, sunFluxSfu, SUN_TB_MM, sunAntTemp, sunKeepDeg, sunKeepDefault };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SunNoise = api;
})(globalThis);   // globalThis is window in a browser
