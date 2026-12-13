/* Named hot and cold features of the radio sky, for labelling the sky chart. Positions are J2000 equatorial values as
 * stated on each object's Wikipedia infobox (checked 2026-12-12; Cas A's galactic coordinates there, 111.7347 / -2.1296,
 * also agree with the Cambridge SNR catalogue G111.7-2.1). Whether each object is visible in OUR noise map is a property
 * of the map: the 2014 Haslam reprocessing removed extragalactic sources stronger than 2 Jy, so Cygnus A, Virgo A (M87)
 * and Centaurus A are labelled here but are NOT in the heat map. We could not find an amateur-radio source naming these
 * objects as EME noise sources, so "amateurs know them" is not claimed. */
(function (root) {
  'use strict';
  const hms = (h, m, s) => (h + m / 60 + s / 3600) * 15, dms = (sign, d, m, s) => sign * (d + m / 60 + s / 3600);
  // inMap: is the object present in js/skymap-data.js (checked by test/skyfeatures-test.js)
  const list = [
    { id: 'sgra', name: 'Galactic centre (Sgr A)', short: 'Sgr A', kind: 'hot', inMap: true, ra: hms(17, 45, 40.0409), dec: dms(-1, 29, 0, 28.118), note: 'Brightest part of the Milky Way at these frequencies.' },
    { id: 'casa', name: 'Cassiopeia A', short: 'Cas A', kind: 'hot', inMap: true, ra: hms(23, 23, 26.0), dec: dms(1, 58, 48, 41), note: 'Supernova remnant, G111.7\u22122.1. About 2,720 Jy at 1 GHz in 1980 (Wikipedia); it fades slowly.' },
    { id: 'crab', name: 'Crab Nebula (Taurus A)', short: 'Crab', kind: 'hot', inMap: true, ra: hms(5, 34, 31.97), dec: dms(1, 22, 0, 52.1), note: 'Supernova remnant, G184.6\u22125.8.' },
    { id: 'vela', name: 'Vela supernova remnant', short: 'Vela', kind: 'hot', inMap: true, ra: hms(8, 35, 20.66), dec: dms(-1, 45, 10, 35.2), note: 'Large remnant (several degrees across); the position is its centre.' },
    { id: 'cyga', name: 'Cygnus A', short: 'Cyg A', kind: 'hot', inMap: false, ra: hms(19, 59, 28.3566), dec: dms(1, 40, 44, 2.096), note: 'Radio galaxy. Not in our noise map (extragalactic sources above 2 Jy were removed), so its noise is not in the heat map.' },
    { id: 'vira', name: 'Virgo A (M87)', short: 'Vir A', kind: 'hot', inMap: false, ra: hms(12, 30, 49.42338), dec: dms(1, 12, 23, 28.0439), note: 'Radio galaxy. Not in our noise map (removed from the source map).' },
    { id: 'cena', name: 'Centaurus A', short: 'Cen A', kind: 'hot', inMap: false, ra: hms(13, 25, 27.615), dec: dms(-1, 43, 1, 8.806), note: 'Radio galaxy. Not in our noise map (removed from the source map).' },
    { id: 'nps', name: 'North Polar Spur ridge (Loop I)', short: 'N Polar Spur', kind: 'hot', inMap: true, l: 31, b: 20, source: 'Dickinson 2018, Galaxies 6, 56: ridge leaves the plane at l\u224830\u00b0 and runs about 30\u00b0', note: 'Bright ridge of Loop I. Position is the map\u2019s own local maximum on the ridge (l 31\u00b0, b 20\u00b0), consistent with the paper\u2019s l\u224830\u00b0.' },
  ];
  // Radio loops as small circles on the sky: Table 1 of Berkhuijsen, Haslam & Salter 1971, A&A 14, 252 ("The small circle parameters of the galactic loops"),
  // read in the scanned paper (https://articles.adsabs.harvard.edu/pdf/1971A%26A....14..252B). Radius = half the tabulated diameter.
  // The same centres appear in Planck 2015 XXV section 5 and in Vidal et al. 2015 (arXiv:1410.4438) Table 1.
  const BHS = 'Berkhuijsen, Haslam & Salter 1971, A&A 14, 252, Table 1.';
  const loops = [
    { id: 'loop1', name: 'Loop I (outline)', short: 'Loop I', l: 329, b: 17.5, radius: 58, note: 'Centre (329 \u00b1 1.5, +17.5 \u00b1 3), diameter 116 \u00b1 4 deg. ' + BHS },
    { id: 'loop2', name: 'Loop II (outline)', short: 'Loop II', l: 100, b: -32.5, radius: 45.5, note: 'Centre (100 \u00b1 2, \u221232.5 \u00b1 3), diameter 91 \u00b1 4 deg. ' + BHS },
    { id: 'loop3', name: 'Loop III (outline)', short: 'Loop III', l: 124, b: 15.5, radius: 32.5, note: 'Centre (124 \u00b1 2, +15.5 \u00b1 3), diameter 65 \u00b1 3 deg. ' + BHS },
    { id: 'loop4', name: 'Loop IV (outline)', short: 'Loop IV', l: 315, b: 48.5, radius: 19.75, note: 'Centre (315 \u00b1 3, +48.5 \u00b1 1), diameter 39.5 \u00b1 2 deg. ' + BHS }];
  const api = { list, loops };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SkyFeatures = api;
})(globalThis);   // globalThis is window in a browser
