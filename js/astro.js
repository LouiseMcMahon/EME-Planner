/* Astronomy core: Sun, Moon, topocentric geometry, galactic coordinates, Doppler.
 * Pure functions, no dependencies. Works in the browser (window.Astro) and Node (module.exports).
 * Moon: Astronomical Almanac low-precision series (~0.3 deg). Sun: Meeus ch.25 (~0.01 deg).
 */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const RE = 6378.137, AU = 149597870.7, C = 299792.458; // km, km, km/s
  const norm360 = x => ((x % 360) + 360) % 360;
  const sind = x => Math.sin(x * D2R), cosd = x => Math.cos(x * D2R);
  const julian = ms => ms / 86400000 + 2440587.5;
  const gmstDeg = JD => {
    const d = JD - 2451545, T = d / 36525;
    return norm360(280.46061837 + 360.98564736629 * d + 0.000387933 * T * T);
  };
  const obliq = T => 23.439291 - 0.0130042 * T;

  // ecliptic lon/lat (deg) + radius -> equatorial-of-date cartesian vector (km)
  function eclToEq(lon, lat, r, eps) {
    const cl = cosd(lat);
    const x = r * cl * cosd(lon), y = r * cl * sind(lon), z = r * sind(lat);
    const ce = cosd(eps), se = sind(eps);
    return [x, y * ce - z * se, y * se + z * ce];
  }

  function sunVec(JD) {
    const T = (JD - 2451545) / 36525;
    const L0 = 280.46646 + 36000.76983 * T;
    const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
    const e = 0.016708634 - 0.000042037 * T;
    const Cc = (1.914602 - 0.004817 * T) * sind(M) + 0.019993 * sind(2 * M) + 0.000289 * sind(3 * M);
    const lon = L0 + Cc, nu = M + Cc;
    const R = 1.000001018 * (1 - e * e) / (1 + e * cosd(nu));
    return eclToEq(lon, 0, R * AU, obliq(T));
  }

  function moonVec(JD) {
    const T = (JD - 2451545) / 36525;
    const lam = 218.32 + 481267.881 * T + 6.29 * sind(135.0 + 477198.87 * T) - 1.27 * sind(259.3 - 413335.36 * T)
      + 0.66 * sind(235.7 + 890534.22 * T) + 0.21 * sind(269.9 + 954397.74 * T)
      - 0.19 * sind(357.5 + 35999.05 * T) - 0.11 * sind(186.5 + 966404.0 * T);
    const bet = 5.13 * sind(93.3 + 483202.02 * T) + 0.28 * sind(228.2 + 960400.89 * T)
      - 0.28 * sind(318.3 + 6003.15 * T) - 0.17 * sind(217.6 - 407332.21 * T);
    const par = 0.9508 + 0.0518 * cosd(135.0 + 477198.87 * T) + 0.0095 * cosd(259.3 - 413335.36 * T)
      + 0.0078 * cosd(235.7 + 890534.22 * T) + 0.0028 * cosd(269.9 + 954397.74 * T);
    return eclToEq(lam, bet, 6378.14 / sind(par), obliq(T));
  }

  // Topocentric az/el/range of an equatorial vector for an observer (geodetic lat, east lon in deg)
  function topo(v, gm, lat, lon) {
    const th = (gm + lon) * D2R, phi = lat * D2R;
    const phip = Math.atan(0.99330562 * Math.tan(phi));
    const o = [RE * Math.cos(phip) * Math.cos(th), RE * Math.cos(phip) * Math.sin(th), RE * Math.sin(phip)];
    const d = [v[0] - o[0], v[1] - o[1], v[2] - o[2]];
    const sp = Math.sin(phi), cp = Math.cos(phi), st = Math.sin(th), ct = Math.cos(th);
    const E = -st * d[0] + ct * d[1];
    const N = -sp * ct * d[0] - sp * st * d[1] + cp * d[2];
    const U = cp * ct * d[0] + cp * st * d[1] + sp * d[2];
    const range = Math.hypot(d[0], d[1], d[2]);
    return { az: norm360(Math.atan2(E, N) * R2D), el: Math.asin(U / range) * R2D, range, v: d };
  }

  function angleBetween(a, b) {
    const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const m = Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2]);
    return Math.acos(Math.max(-1, Math.min(1, dot / m))) * R2D;
  }

  function vecToRaDec(v) {
    const r = Math.hypot(v[0], v[1], v[2]);
    return { ra: norm360(Math.atan2(v[1], v[0]) * R2D), dec: Math.asin(v[2] / r) * R2D };
  }

  // alt/az -> RA/Dec for given local sidereal time (deg)
  function horizToEq(az, el, lat, lst) {
    const A = az * D2R, h = el * D2R, p = lat * D2R;
    const sd = Math.sin(h) * Math.sin(p) + Math.cos(h) * Math.cos(p) * Math.cos(A);
    const dec = Math.asin(Math.max(-1, Math.min(1, sd)));
    const H = Math.atan2(-Math.sin(A) * Math.cos(h), Math.sin(h) * Math.cos(p) - Math.cos(h) * Math.sin(p) * Math.cos(A));
    return { ra: norm360(lst - H * R2D), dec: dec * R2D };
  }
  function eqToHoriz(ra, dec, lat, lst) {
    const H = (lst - ra) * D2R, d = dec * D2R, p = lat * D2R;
    const se = Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H);
    const az = Math.atan2(-Math.cos(d) * Math.sin(H), Math.sin(d) * Math.cos(p) - Math.cos(d) * Math.sin(p) * Math.cos(H));
    return { az: norm360(az * R2D), el: Math.asin(Math.max(-1, Math.min(1, se))) * R2D };
  }

  // Galactic <-> equatorial (J2000; precession to date ignored, <0.4 deg)
  const raGP = 192.85948 * D2R, decGP = 27.12825 * D2R, lNCP = 122.93192 * D2R;
  function eqToGal(ra, dec) {
    const a = ra * D2R, d = dec * D2R;
    const sb = Math.sin(d) * Math.sin(decGP) + Math.cos(d) * Math.cos(decGP) * Math.cos(a - raGP);
    const l = lNCP - Math.atan2(Math.cos(d) * Math.sin(a - raGP),
      Math.sin(d) * Math.cos(decGP) - Math.cos(d) * Math.sin(decGP) * Math.cos(a - raGP));
    return { l: norm360(l * R2D), b: Math.asin(Math.max(-1, Math.min(1, sb))) * R2D };
  }
  function galToEq(l, b) {
    const L = l * D2R, B = b * D2R;
    const sd = Math.sin(B) * Math.sin(decGP) + Math.cos(B) * Math.cos(decGP) * Math.cos(lNCP - L);
    const ra = raGP + Math.atan2(Math.cos(B) * Math.sin(lNCP - L),
      Math.sin(B) * Math.cos(decGP) - Math.cos(B) * Math.sin(decGP) * Math.cos(lNCP - L));
    return { ra: norm360(ra * R2D), dec: Math.asin(Math.max(-1, Math.min(1, sd))) * R2D };
  }

  // Two-way EME Doppler shift (Hz) at freqMHz. Negative while the Moon is receding.
  function dopplerHz(ms, lat, lon, freqMHz) {
    const dt = 30000;
    const r = t => { const jd = julian(t); return topo(moonVec(jd), gmstDeg(jd), lat, lon).range; };
    const rr = (r(ms + dt) - r(ms - dt)) / ((2 * dt) / 1000); // km/s
    return -2 * freqMHz * 1e6 * rr / C;
  }

  // Fraction of the disc illuminated
  function moonIllum(JD) {
    const e = angleBetween(moonVec(JD), sunVec(JD));
    return (1 - Math.cos(e * D2R)) / 2;
  }

  // Radio refraction (deg) to add to a geometric (airless) elevation elDeg, for a station hKm above sea level, in the ITU reference
  // atmosphere: Recommendation ITU-R P.834-9 eq. (14). Stated for 0-3 km altitude, approximate for elevations of 10-90 deg; we also
  // use it down to -1 deg (just below the geometric horizon, where the formula still behaves).
  function refractionDeg(elDeg, hKm) {
    const h = hKm || 0, t = Math.max(-1, elDeg);
    return 1 / (1.728 + 0.5411 * t + 0.03723 * t * t + h * (0.1815 + 0.06272 * t + 0.01380 * t * t) + h * h * (0.01727 + 0.008288 * t));
  }
  // Moon's phase as degrees after Full Moon (0 = full, 180 = new): difference of ecliptic longitudes minus 180.
  function moonPhaseAfterFull(JD) {
    const eps = obliq((JD - 2451545) / 36525), lon = v => { const ce = cosd(eps), se = sind(eps); return Math.atan2(v[1] * ce + v[2] * se, v[0]) * R2D; };
    // Stryker disable next-line ArithmeticOperator: subtracting or adding 180 gives the same angle modulo 360
    return norm360(lon(moonVec(JD)) - lon(sunVec(JD)) - 180);
  }

  const api = { refractionDeg, moonPhaseAfterFull, D2R, R2D, norm360, julian, gmstDeg, sunVec, moonVec, topo, angleBetween, vecToRaDec,
    horizToEq, eqToHoriz, eqToGal, galToEq, dopplerHz, moonIllum };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Astro = api;
})(globalThis);   // globalThis is window in a browser
