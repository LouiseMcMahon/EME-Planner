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

// ---- EXIF parser: build a minimal big-endian JPEG with GPS lat/lon + heading ----
{
  const E = require('../js/exif.js');
  const bytes = [];
  const w16 = x => bytes.push((x >> 8) & 255, x & 255);
  const w32 = x => bytes.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255);
  // TIFF layout (offsets from TIFF start): header 8, IFD0 at 8 (1 entry -> GPS ptr), GPS IFD at 26
  const tiff = [];
  const t16 = x => tiff.push((x >> 8) & 255, x & 255), t32 = x => tiff.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255);
  tiff.push(0x4D, 0x4D); t16(42); t32(8);
  t16(1); t16(0x8825); t16(4); t32(1); t32(26); t32(0);              // IFD0: GPSInfo pointer -> 26
  // GPS IFD: 5 entries at 26 => 2 + 5*12 + 4 = 66 bytes -> data starts at 92
  t16(5);
  t16(1); t16(2); t32(2); tiff.push(0x4E, 0, 0, 0);                   // LatRef N
  t16(2); t16(5); t32(3); t32(92);                                     // Lat rationals @92 (24 bytes)
  t16(3); t16(2); t32(2); tiff.push(0x57, 0, 0, 0);                   // LonRef W
  t16(4); t16(5); t32(3); t32(116);                                    // Lon rationals @116
  t16(17); t16(5); t32(1); t32(140);                                   // ImgDirection @140
  t32(0);
  [[51, 1], [31, 1], [1560, 100], [0, 1], [7, 1], [3000, 100], [27850, 100]].forEach(() => {});
  const rat = (n, d) => { t32(n); t32(d); };
  rat(51, 1); rat(31, 1); rat(1560, 100);          // 51 + 31/60 + 15.6/3600 = 51.5210
  rat(0, 1); rat(7, 1); rat(3000, 100);            // 0 + 7/60 + 30/3600 = 0.1250 W
  rat(27850, 100);                                  // heading 278.5
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  bytes.push(0xFF, 0xD8, 0xFF, 0xE1); w16(app1.length + 2); bytes.push(...app1); bytes.push(0xFF, 0xD9);
  const r = E.readExif(new Uint8Array(bytes).buffer);
  near('EXIF lat', r.lat, 51.521, 0.0005);
  near('EXIF lon', r.lon, -0.125, 0.0005);
  near('EXIF heading', r.heading, 278.5, 0.01);
  if (E.readExif(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).buffer) !== null) { fail++; console.log('FAIL non-JPEG should be null'); }
}
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All good (incl. EXIF)');
