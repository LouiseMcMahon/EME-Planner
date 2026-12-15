// Sanity checks against published reference values. Run: node test/test.js
const A = require('../js/astro.js');
const M = require('../js/model.js');
let fail = 0;
const near = (name, got, want, tol) => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + ': got ' + got.toFixed(3) + ', want ' + want + ' +/-' + tol);
};

// Meeus ex. 47.a: Moon, 1992 Apr 12 0h TD
let jd = 2448724.5;
let rd = A.vecToRaDec(A.moonVec(jd));
near('moon RA (deg)', rd.ra, 134.688, 0.4);
near('moon Dec (deg)', rd.dec, 13.768, 0.4);
near('moon distance (km)', Math.hypot(...A.moonVec(jd)), 368409.7, 2500);

// Meeus ex. 25.a: Sun, 1992 Oct 13 0h TD
rd = A.vecToRaDec(A.sunVec(2448908.5));
near('sun RA (deg)', rd.ra, 198.380, 0.05);
near('sun Dec (deg)', rd.dec, -7.785, 0.05);
near('sun distance (AU)', Math.hypot(...A.sunVec(2448908.5)) / 149597870.7, 0.99766, 0.0003);

// Galactic centre RA 266.405 Dec -28.936 -> l=0,b=0 ; round trip
let gal = A.eqToGal(266.405, -28.936);
near('GC b', gal.b, 0, 0.05);
near('GC l (wrapped)', ((gal.l + 180) % 360) - 180, 0, 0.05);
const back = A.galToEq(123.4, -45.6), g2 = A.eqToGal(back.ra, back.dec);
near('gal round-trip l', g2.l, 123.4, 1e-6);
near('gal round-trip b', g2.b, -45.6, 1e-6);

// Horizon <-> equatorial round trip
const eq = A.horizToEq(200, 35, 52, 100), hz = A.eqToHoriz(eq.ra, eq.dec, 52, 100);
near('altaz round-trip az', hz.az, 200, 1e-6);
near('altaz round-trip el', hz.el, 35, 1e-6);

// Sun at local noon on the equinox from Greenwich should be ~38 deg elevation due south (lat 52)
const t = Date.UTC(2026, 2, 20, 12, 0, 0), jt = A.julian(t);
const ts = A.topo(A.sunVec(jt), A.gmstDeg(jt), 51.5, 0);
near('equinox noon sun el (deg)', ts.el, 90 - 51.5, 1.0);
near('equinox noon sun az (deg)', ts.az, 180, 3);

// Maidenhead
const ll = M.parseLocation('IO91wm');
near('IO91wm lat', ll.lat, 51.521, 0.01);
near('IO91wm lon', ll.lon, -0.125, 0.01);
console.log('locator round trip:', M.latLonToLoc(51.5, -0.12));

// Doppler: should be within +/- ~600 Hz at 144 MHz one-way... two-way ~ +/-600 Hz => <1000
const dop = A.dopplerHz(t, 51.5, 0, 144);
near('144 MHz doppler magnitude < 700', Math.min(Math.abs(dop), 700), Math.abs(dop), 0);

// Sky model: cold pole vs GC at 144 MHz
console.log('Tsky 144MHz  pole', M.tSky(0, 90, 144).toFixed(0), 'K  anticentre', M.tSky(180, 0, 144).toFixed(0), 'K  GC', M.tSky(0, 0, 144).toFixed(0), 'K');

if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All good');

if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All good');
