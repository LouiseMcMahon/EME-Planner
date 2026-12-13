/* Faraday rotation of the EME signal through the ionosphere: a PROTOTYPE, not verified against measurements.
 * Physics (standard cold-plasma result, constant computed from CODATA values below):
 *   rotation (rad) = e^3 / (8 pi^2 eps0 m_e^2 c f^2) * integral( N B_parallel dl )  =  K * B_par * slantTEC / f^2   (SI units)
 * Our simplifications (all "Our assumption" on data.html): a single thin shell at the F2-layer height (from the same map) instead of a layer;
 * slant TEC = vertical TEC / cos(zenith angle at the pierce point); B_par = WMM2025 field at the pierce point projected on the ray;
 * spherical Earth for the geometry. Vertical TEC and F2 height come from NOAA GloTEC maps (server/iono.js).
 * Data are only available for roughly the last day, so any other time uses the map from the same UT time of day: PERSISTENCE, flagged as such. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const WMM = (typeof require !== 'undefined') ? require('./wmm.js') : root.WMM;
  const E = 1.602176634e-19, ME = 9.1093837015e-31, EPS0 = 8.8541878128e-12, C = 299792458, RE = 6371;   // CODATA 2018 values; mean Earth radius (km)
  const K = E ** 3 / (8 * Math.PI ** 2 * EPS0 * ME ** 2 * C);       // about 2.36e4 (SI)
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  // geometry of the ray from a station toward the Moon (azimuth from north, elevation), thin shell at hKm
  function pierce(latDeg, lonDeg, azDeg, elDeg, hKm) {
    const f = latDeg * D2R, l = lonDeg * D2R, a = azDeg * D2R, e = elDeg * D2R;
    const U = [Math.cos(f) * Math.cos(l), Math.cos(f) * Math.sin(l), Math.sin(f)], Ee = [-Math.sin(l), Math.cos(l), 0],
      N = [-Math.sin(f) * Math.cos(l), -Math.sin(f) * Math.sin(l), Math.cos(f)];
    const d = [0, 1, 2].map(i => Math.cos(e) * (Math.sin(a) * Ee[i] + Math.cos(a) * N[i]) + Math.sin(e) * U[i]);
    const t = -RE * Math.sin(e) + Math.sqrt((RE * Math.sin(e)) ** 2 + (RE + hKm) ** 2 - RE ** 2), p = [0, 1, 2].map(i => RE * U[i] + t * d[i]), pr = Math.hypot(p[0], p[1], p[2]);
    return { lat: Math.asin(p[2] / pr) * R2D, lon: Math.atan2(p[1], p[0]) * R2D, d, p, pr, cosChi: (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / pr, pathKm: t };
  }
  // B parallel to the ray (tesla, positive along the direction of travel) at the pierce point
  function bParallel(px, ms) {
    const f = WMM.field(px.lat, px.lon, px.pr - RE, WMM.decimalYear(ms)), la = px.lat * D2R, lo = px.lon * D2R;
    const U = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], Ee = [-Math.sin(lo), Math.cos(lo), 0],
      N = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)];
    const B = [0, 1, 2].map(i => (f.x * N[i] + f.y * Ee[i] - f.z * U[i]) * 1e-9);
    return { bpar: B[0] * px.d[0] + B[1] * px.d[1] + B[2] * px.d[2], total: f.f * 1e-9, incl: f.incl };
  }
  const rotationRad = (fMHz, tecuSlant, bPar) => K * bPar * (tecuSlant * 1e16) / (fMHz * 1e6) ** 2;
  // Ionosphere maps from /api/ionosphere
  function Iono(data) {
    const g = data.grid, S = data.scale || 10, day = 86400000;
    const maps = data.maps.map(m => ({ t: m.t, tod: ((m.t % day) + day) % day, tec: m.tec, hm: m.hm })).sort((a, b) => a.tod - b.tod);
    const val = (arr, i, j) => arr[Math.min(g.nlat - 1, Math.max(0, i)) * g.nlon + ((j % g.nlon) + g.nlon) % g.nlon];
    function spatial(arr, lat, lon) {
      const fi = (lat - g.lat0) / g.dlat, fj = (lon - g.lon0) / g.dlon, i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j;
      return (1 - a) * ((1 - b) * val(arr, i, j) + b * val(arr, i, j + 1)) + a * ((1 - b) * val(arr, i + 1, j) + b * val(arr, i + 1, j + 1));
    }
    this.latest = data.latest; this.fetched = data.fetched; this.stale = !!data.stale;
    this.at = (lat, lon, ms) => {
      const tod = ((ms % day) + day) % day;
      // Stryker disable EqualityOperator: a map exactly at this time gives the same value whichever neighbour is chosen (weight 0 or 1)
      let hi = maps.findIndex(m => m.tod > tod);
      if (hi < 0) hi = 0;
      // Stryker restore EqualityOperator
      const lo = (hi - 1 + maps.length) % maps.length, A = maps[lo], B = maps[hi];
      let span = ((B.tod - A.tod) + day) % day || day, off = ((tod - A.tod) + day) % day, w = Math.min(1, Math.max(0, off / span));
      const tec = ((1 - w) * spatial(A.tec, lat, lon) + w * spatial(B.tec, lat, lon)) / S, hm = (1 - w) * spatial(A.hm, lat, lon) + w * spatial(B.hm, lat, lon);
      const real = ms <= data.latest + 30 * 60000 && ms >= data.latest - 24 * 3600000;
      return { tecu: tec, hmKm: hm, real };
    };
  }
  // Faraday rotation for a station: returns degrees (one way) and the ingredients. az/el: direction of the Moon.
  function rotation(iono, pos, ms, fMHz) {
    if (!pos || typeof pos !== 'object') throw new TypeError('rotation: pos must be { lat, lon, az, el }');
    const latDeg = pos.lat, lonDeg = pos.lon, azDeg = pos.az, elDeg = pos.el;
    if (elDeg <= 2) return null;                           // too low for a thin-shell estimate
    let hm = 350, px = pierce(latDeg, lonDeg, azDeg, elDeg, hm), io = iono.at(px.lat, px.lon, ms);
    hm = io.hmKm; px = pierce(latDeg, lonDeg, azDeg, elDeg, hm); io = iono.at(px.lat, px.lon, ms);
    const b = bParallel(px, ms), slant = io.tecu / px.cosChi, deg = rotationRad(fMHz, slant, b.bpar) * R2D;
    return { deg, vTecu: io.tecu, slantTecu: slant, bparUT: b.bpar * 1e6, btotUT: b.total * 1e6, pierceLat: px.lat, pierceLon: px.lon, hmKm: hm, real: io.real };
  }
  const api = { K, rotationRad, pierce, bParallel, Iono, rotation };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Faraday = api;
})(globalThis);   // globalThis is window in a browser
