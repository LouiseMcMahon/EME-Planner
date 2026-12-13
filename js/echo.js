/* Echo from a rough, rotating Moon: how the echo is spread over the lunar disk, what a narrow beam misses of it,
 * how far libration spreads it in frequency, and how much of it a receiver of a given bandwidth collects.
 * Works in the browser (window.Echo) and Node (module.exports). Needs Astro.
 *
 * Sources (see data.html, section 4):
 *  - Brightness across the disk: Taylor, "Frequency-Dependent Characteristics of the EME Path" (2010), Figure 2,
 *    cumulative echo power inside a given fraction of the disk radius, derived from Hagfors (1970). Digitised by us.
 *  - Below 430 MHz the curve is held at 430 MHz: Burns (1968) found lunar scattering "nearly independent of wavelength"
 *    for wavelengths above 68 cm. Above 8 GHz it is extrapolated (ours).
 *  - Libration: the Moon's spin axis and rate from the IAU WGCCRE 2009 report (as copied in NAIF pck00010.tpc);
 *    apparent rotation = spin minus the rotation of the line of sight (Taylor 2010: limb-to-limb spread 4 f R Omega / c).
 */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const Astro = (typeof require !== 'undefined') ? require('./astro.js') : root.Astro;
  const D2R = Math.PI / 180, C_KM = 299792.458, R_MOON = 1737.4;   // km/s, km (IAU mean radius)

  // Cumulative fraction of echo power inside rho = 0, 0.05, ... 1 of the disk radius (Taylor 2010 Fig. 2, digitised).
  const PROFILE_F = [430, 1300, 8000];
  const PROFILE = [
    [0.000, 0.130, 0.343, 0.507, 0.635, 0.715, 0.773, 0.818, 0.853, 0.881, 0.900, 0.916, 0.930, 0.943, 0.955, 0.965, 0.976, 0.983, 0.992, 0.997, 1.000],
    [0.000, 0.095, 0.257, 0.407, 0.532, 0.623, 0.693, 0.747, 0.789, 0.825, 0.852, 0.874, 0.896, 0.915, 0.935, 0.951, 0.966, 0.980, 0.992, 0.997, 1.000],
    [0.000, 0.047, 0.132, 0.225, 0.318, 0.397, 0.470, 0.537, 0.597, 0.654, 0.707, 0.754, 0.795, 0.832, 0.870, 0.903, 0.933, 0.958, 0.980, 0.992, 1.000]];
  const NG = PROFILE[0].length - 1;

  // Cumulative profile at fMHz: interpolated in log frequency; held below 430 MHz; above 8 GHz continued along the
  // 1.3 -> 8 GHz trend (ours, extrapolateAbove8 = false holds it at 8 GHz), never darker at the limb than a uniform disk.
  function profile(fMHz, o) {
    o = o || {};
    const lf = Math.log(Math.max(fMHz, PROFILE_F[0]));
    // Stryker disable next-line EqualityOperator: at exactly 1300 MHz both neighbouring segments give the same curve
    let i = lf <= Math.log(PROFILE_F[1]) ? 0 : 1;
    let t = (lf - Math.log(PROFILE_F[i])) / (Math.log(PROFILE_F[i + 1]) - Math.log(PROFILE_F[i]));
    // Stryker disable next-line EqualityOperator: t = 1 is set to 1 either way
    if (t > 1 && o.extrapolateAbove8 === false) t = 1;
    const c = PROFILE[i].map((v, k) => v + t * (PROFILE[i + 1][k] - v));
    // Stryker disable next-line EqualityOperator: the last entry of every curve is already 1
    for (let k = 0; k <= NG; k++) {
      const rho = k / NG;
      c[k] = Math.min(1, Math.max(c[k], rho * rho, k ? c[k - 1] : 0));
    }
    return c;
  }
  // Radius (fraction of the disk) inside which a fraction q of the echo power comes from.
  function radiusFor(fMHz, q, o) {
    const c = profile(fMHz, o);
    // Stryker disable next-line EqualityOperator: where c[k] equals q exactly the interpolation gives the same radius from the next segment
    for (let k = 1; k <= NG; k++) if (c[k] >= q) return (k - 1 + (q - c[k - 1]) / (c[k] - c[k - 1])) / NG;
    return 1;
  }

  // Rings of the disk: [rho, power fraction], fine enough for beam weighting and spectra.
  function rings(fMHz, o) {
    const c = profile(fMHz, o), out = [], sub = 10;
    for (let k = 0; k < NG; k++) for (let j = 0; j < sub; j++) {
      out.push([(k + (j + 0.5) / sub) / NG, (c[k + 1] - c[k]) / sub]);
    }
    return out;
  }
  // Gaussian beam power pattern, beamDeg = full width at half power; 1 when no beam is given.
  const beamGain = (offDeg, beamDeg) => beamDeg > 0 ? Math.exp(-4 * Math.LN2 * (offDeg / beamDeg) ** 2) : 1;

  // Fraction of the echo a pair of beams (each pointed at the Moon's centre) collects, relative to the Handbook's
  // assumption of full gain over the whole disk. For a self-echo pass the same beam twice.
  function beamFraction(fMHz, beamA, beamB, dKm, o) {
    const rDeg = Math.asin(R_MOON / (dKm || 384400)) / D2R;
    let s = 0;
    for (const [rho, p] of rings(fMHz, o)) s += p * beamGain(rho * rDeg, beamA) * beamGain(rho * rDeg, beamB);
    return s;
  }
  const beamLossDb = (fMHz, beamA, beamB, dKm, o) => -10 * Math.log10(beamFraction(fMHz, beamA, beamB, dKm, o));

  // ---- Libration -----------------------------------------------------------------------------------------------
  // IAU WGCCRE 2009 Moon rotation (NAIF pck00010): pole RA/Dec (ICRF, deg) with the periodic terms; spin 13.17635815 deg/day.
  const E0 = [125.045, 250.089, 260.008, 176.625, 357.529, 311.589, 134.963, 276.617, 34.226, 15.134, 119.743, 239.961, 25.053];
  const E1 = [-1935.5364525, -3871.072905, 475263.3328725, 487269.629985, 35999.0509575, 964468.49931, 477198.869325,
    12006.300765, 63863.5132425, -5806.6093575, 131.84064, 6003.1503825, 473327.79642];   // deg per Julian century
  const NP_RA = [-3.8787, -0.1204, 0.0700, -0.0172, 0, 0.0072, 0, 0, 0, -0.0052, 0, 0, 0.0043];
  const NP_DEC = [1.5419, 0.0239, -0.0278, 0.0068, 0, -0.0029, 0.0009, 0, 0, 0.0008, 0, 0, -0.0009];
  const SPIN = 13.17635815 * D2R / 86400;                            // rad/s
  function moonPoleJ2000(JD) {
    const T = (JD - 2451545) / 36525;
    let ra = 269.9949 + 0.0031 * T, dec = 66.5392 + 0.0130 * T;
    for (let i = 0; i < 13; i++) { const E = (E0[i] + E1[i] * T) * D2R; ra += NP_RA[i] * Math.sin(E); dec += NP_DEC[i] * Math.cos(E); }
    return [Math.cos(dec * D2R) * Math.cos(ra * D2R), Math.cos(dec * D2R) * Math.sin(ra * D2R), Math.sin(dec * D2R)];
  }
  // J2000 -> mean equator of date (Meeus, Astronomical Algorithms, eq. 21.2/21.4), to match Astro's frame.
  function precess(v, JD) {
    const T = (JD - 2451545) / 36525, as = D2R / 3600;
    const z = (2306.2181 * T + 1.09468 * T * T) * as, ze = (2306.2181 * T + 0.30188 * T * T) * as, th = (2004.3109 * T - 0.42665 * T * T) * as;
    const cz = Math.cos(z), sz = Math.sin(z), cze = Math.cos(ze), sze = Math.sin(ze), ct = Math.cos(th), st = Math.sin(th);
    const [x, y, w] = v;
    return [(cze * ct * cz - sze * sz) * x + (-sze * ct * cz - cze * sz) * y + (-st * cz) * w,
      (cze * ct * sz + sze * cz) * x + (-sze * ct * sz + cze * cz) * y + (-st * sz) * w,
      (cze * st) * x + (-sze * st) * y + ct * w];
  }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const m = Math.hypot(a[0], a[1], a[2]); return [a[0] / m, a[1] / m, a[2] / m]; };

  // One-way libration vector for an observer: g = (w_los - w_moon) x u (rad/s). A point r on the Moon (km, from its
  // centre) changes the one-way range rate by r . g. Its size is the apparent rotation rate across the line of sight.
  function librationVec(ms, lat, lon) {
    const dt = 30000, at = t => { const jd = Astro.julian(t); return Astro.topo(Astro.moonVec(jd), Astro.gmstDeg(jd), lat, lon); };
    const a = at(ms - dt), b = at(ms + dt), m = at(ms);
    const u = unit(m.v), ua = unit(a.v), ub = unit(b.v);
    const du = [(ub[0] - ua[0]) / (2 * dt / 1000), (ub[1] - ua[1]) / (2 * dt / 1000), (ub[2] - ua[2]) / (2 * dt / 1000)];
    const wLos = cross(u, du), jd = Astro.julian(ms), p = precess(moonPoleJ2000(jd), jd);
    const w = [wLos[0] - SPIN * p[0], wLos[1] - SPIN * p[1], wLos[2] - SPIN * p[2]];
    return { g: cross(w, u), u, el: m.el, range: m.range };
  }
  // Half-width f0 (Hz) of the echo spectrum, limb to centre: self-echo when b is omitted, else the path A -> B.
  // Limb-to-limb spread is 2 f0 (Taylor 2010: 4 f R Omega / c for a self-echo).
  function dopplerHalfHz(fMHz, ms, a, b) {
    const ga = librationVec(ms, a.lat, a.lon).g, gb = b ? librationVec(ms, b.lat, b.lon).g : ga;
    const g = [ga[0] + gb[0], ga[1] + gb[1], ga[2] + gb[2]];
    return fMHz * 1e6 * R_MOON * Math.hypot(g[0], g[1], g[2]) / C_KM;
  }

  // ---- Spectrum and spreading loss ----------------------------------------------------------------------------
  // Echo power spectrum in n bins over x = -1..1 (x = Doppler offset / f0), weighted by the beams. Sums to 1.
  function spectrum(fMHz, o) {
    o = o || {};
    const n = o.n || 200, s = new Array(n).fill(0), rDeg = Math.asin(R_MOON / (o.dKm || 384400)) / D2R;
    let tot = 0;
    for (const [rho, p0] of rings(fMHz, o)) {
      const p = p0 * beamGain(rho * rDeg, o.beamA) * beamGain(rho * rDeg, o.beamB);
      tot += p;
      // Stryker disable next-line EqualityOperator: bin n would be empty (its lower edge is 1, above rho)
      for (let i = 0; i < n; i++) {
        const lo = Math.max(-rho, -1 + 2 * i / n), hi = Math.min(rho, -1 + 2 * (i + 1) / n);
        // Stryker disable next-line EqualityOperator: an empty overlap adds zero
        if (hi > lo) s[i] += p * (Math.asin(hi / rho) - Math.asin(lo / rho)) / Math.PI;
      }
    }
    return s.map(v => v / tot);
  }
  // Fraction of the echo power inside a window of width bwHz centred on the echo, for spectrum half-width f0Hz.
  function inBandFraction(spec, f0Hz, bwHz) {
    if (!(f0Hz > 0)) return 1;
    const n = spec.length, half = bwHz / (2 * f0Hz);
    // Stryker disable next-line EqualityOperator: a window exactly as wide as the spectrum collects all of it, to within rounding
    if (half >= 1) return 1;
    let s = 0;
    // Stryker disable next-line EqualityOperator: bin n would be empty (its lower edge is 1, above half)
    for (let i = 0; i < n; i++) {
      const lo = Math.max(-half, -1 + 2 * i / n), hi = Math.min(half, -1 + 2 * (i + 1) / n);
      // Stryker disable next-line EqualityOperator: an empty overlap adds zero
      if (hi > lo) s += spec[i] * (hi - lo) / (2 / n);
    }
    return s;
  }
  const spreadLossDb = (spec, f0Hz, bwHz) => -10 * Math.log10(inBandFraction(spec, f0Hz, bwHz));
  // Widths (as fractions of the limb-to-limb spread) of the autocorrelation of the spectrum at 50 % and 10 %:
  // Taylor's w50 and w10.
  function acfWidths(spec) {
    const n = spec.length, a = [];
    // Stryker disable next-line EqualityOperator: an extra lag n is never read below
    for (let k = 0; k < n; k++) {
      let s = 0;
      for (let i = 0; i + k < n; i++) s += spec[i] * spec[i + k];
      a.push(s);
    }
    // Stryker disable next-line EqualityOperator: lag n does not exist (undefined fails the comparison)
    const at = q => { for (let k = 1; k < n; k++) if (a[k] <= q * a[0]) return (k - 1 + (a[k - 1] - q * a[0]) / (a[k - 1] - a[k])) / n; return 1; };
    return { w50: 2 * at(0.5), w10: 2 * at(0.1) };   // full widths, as a fraction of the full 2 f0 span
  }

  const api = { R_MOON, PROFILE_F, PROFILE, SPIN, profile, radiusFor, beamFraction, beamLossDb, moonPoleJ2000, precess,
    librationVec, dopplerHalfHz, spectrum, inBandFraction, spreadLossDb, acfWidths };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Echo = api;
})(globalThis);   // globalThis is window in a browser
