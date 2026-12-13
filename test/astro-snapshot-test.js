// Exact numbers from js/astro.js (Sun, Moon, topocentric geometry, coordinates, Doppler, refraction, phase), compared with stored snapshots
// (see test/snap.js). Run: node test/astro-snapshot-test.js
const A = require('../js/astro.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('constants', [A.D2R, A.R2D, Object.keys(A)]);
const dates = [Date.UTC(2000, 0, 1, 12), Date.UTC(1990, 5, 15, 3), Date.UTC(2026, 11, 12, 0), Date.UTC(2026, 11, 12, 13, 27), Date.UTC(2026, 5, 21, 6), Date.UTC(2040, 2, 20, 18), Date.UTC(2100, 0, 1), Date.UTC(1970, 0, 1), Date.UTC(1900, 0, 1), Date.UTC(2026, 0, 3, 23, 59), Date.UTC(2026, 6, 5, 11)];
const jds = dates.map(A.julian);
snap('julian day', [dates.map(A.julian), A.julian(0), A.julian(-86400000)]);
snap('sidereal time', jds.map(A.gmstDeg).concat([A.gmstDeg(2451545), A.gmstDeg(2451545.5), A.gmstDeg(0), A.gmstDeg(2488069.5)]));
snap('Sun', jds.map(A.sunVec));
snap('Moon', jds.map(A.moonVec));
snap('normalised angles', [0, 360, 720, 359.999, -0.001, -360, -361, 1e-9, 725.5, -725.5, 180, 1e7, -1e7].map(A.norm360));
const places = [[51.5, -0.7], [0, 0], [-34, 151], [89, 10], [-89.9, 100], [40, -75], [35.7, 139.7], [-54.8, -68.3], [0.01, 179.9], [60, -179.9]];
snap('topocentric', jds.slice(0, 6).flatMap(jd => places.flatMap(([la, lo]) => [A.moonVec(jd), A.sunVec(jd)].map(v => A.topo(v, A.gmstDeg(jd), la, lo)))));
snap('topocentric of fixed vectors', [[1e5, 0, 0], [0, 1e5, 0], [0, 0, 1e5], [-1e5, 0, 0], [3e5, 2e5, 1e5], [4e3, 4e3, 4e3], [-3e5, -2e5, -1e5], [0, 0, -1e5]].flatMap(v => [[0, 0, 0], [30, 45, 100], [90, 10, -70], [-90, 200, 15], [23.4, 0.001, 359]].map(([gm, la, lo]) => A.topo(v, gm, la, lo))));
const vs = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 1, 1], [-1, 0, 0], [2, 0, 0], [0, -3, 0], [1, 1e-9, 0], [1, 0.5, 0.25], [-0.3, 0.8, 0.1]];
snap('angle between vectors', vs.flatMap(a => vs.map(b => A.angleBetween(a, b))));
snap('vector to right ascension and declination', vs.concat([[0, 0, -1], [-1, -1, -1], [1e5, 2e5, -3e5]]).map(A.vecToRaDec));
const lsts = [0, 90, 180, 270, 359.9, 45.5];
snap('horizon to equatorial', [[0, 0], [90, 30], [180, 45], [270, 60], [45, 89.9], [10, -20], [359.9, 5], [135, 0], [0, 90], [200, -89.9]].flatMap(([az, el]) => [[51.5, 0], [0, 100], [-34, 200], [89.9, 359], [-89.9, 10]].flatMap(([la, ls]) => A.horizToEq(az, el, la, ls))));
snap('equatorial to horizon', [[0, 0], [90, 30], [180, -45], [270, 60], [359.9, 89.9], [45, -89.9], [123.4, 12.3]].flatMap(([ra, dec]) => [[51.5, 0], [0, 100], [-34, 200], [89.9, 359], [-89.9, 10]].map(([la, ls]) => A.eqToHoriz(ra, dec, la, ls))));
const gals = [[0, 0], [0, 90], [0, -90], [180, 0], [123.4, 56.7], [359.9, 0.1], [90, 45], [270, -45], [30, 10], [300, -60]];
snap('galactic to equatorial', gals.map(([l, b]) => A.galToEq(l, b)));
snap('equatorial to galactic', [[0, 0], [90, 30], [180, -45], [270, 60], [266.4, -28.9], [192.85948, 27.12825], [12.8, 85], [359.9, -89.9], [83.6, 22], [299.9, 40.7]].map(([ra, dec]) => A.eqToGal(ra, dec)));
snap('round trip of galactic coordinates', gals.map(([l, b]) => { const e = A.galToEq(l, b), g = A.eqToGal(e.ra, e.dec); return [g.l, g.b]; }));
snap('Doppler', [144, 432, 1296, 10368].flatMap(f => dates.slice(0, 6).flatMap(t => places.slice(0, 5).map(([la, lo]) => A.dopplerHz(t, la, lo, f)))));
snap('illumination', jds.concat([2451550.1, 2451565.3, 2451579.9, 2451590.2]).map(A.moonIllum));
snap('phase after full', jds.concat([2451550.1, 2451565.3, 2451579.9, 2451590.2]).map(A.moonPhaseAfterFull));
const els = [-30, -2, -1.0001, -1, -0.9999, -0.5, 0, 0.1, 0.5, 1, 2, 5, 10, 20, 30, 45, 60, 89, 90];
snap('refraction', els.flatMap(e => [A.refractionDeg(e), A.refractionDeg(e, 0), A.refractionDeg(e, 0.5), A.refractionDeg(e, 1), A.refractionDeg(e, 3), A.refractionDeg(e, undefined), A.refractionDeg(e, null)]));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All astronomy snapshot tests passed');
