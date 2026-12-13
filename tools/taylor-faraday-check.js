'use strict';
/* Compare our thin-shell Faraday estimate with K1JT's measured echo polarisation, 2-3 January 2015 at W2PU, Princeton
 * (Taylor, QEX Sep/Oct 2016, section 3.2: at 144 MHz the angle rose from about 60 to 200 deg in the two hours around local sunset,
 * then fell through about 1080 deg over the next five hours, and changed only slightly from 0400 UTC until moonset).
 * Ionosphere: UPC-IonSAT rapid global maps (IONEX, 15 min, single shell at 450 km), public at https://chapman.upc.es/tomion/rapid/2015/
 * Usage: node tools/taylor-faraday-check.js <dir containing uqrg0020.15i and uqrg0030.15i (decompressed)>
 * Station position: Princeton, NJ, approximate (40.35 N, 74.65 W); the paper does not print the coordinates.
 * Magnetic field: WMM2025 extrapolated back to 2015 (outside its valid range); we also report the result with the 2025 field to show the sensitivity. */
const fs = require('fs'), path = require('path');
const A = require('../js/astro.js'), F = require('../js/faraday.js');
const dir = process.argv[2]; if (!dir) { console.error('give the folder with the two IONEX files'); process.exit(1); }

const nums = (line, a, b) => line.slice(a, b).trim().split(/\s+/).map(Number);
// Header fields we need (grid limits, TEC exponent, shell height); returns the header and the line index after END OF HEADER.
function readHeader(L) {
  const hdr = {}; let i = 0;
  for (; i < L.length; i++) {
    const lab = L[i].slice(60).trim();
    if (lab === 'LAT1 / LAT2 / DLAT') hdr.lat = nums(L[i], 0, 60);
    if (lab === 'LON1 / LON2 / DLON') hdr.lon = nums(L[i], 0, 60);
    if (lab === 'EXPONENT') hdr.exp = Number(L[i].slice(0, 60));
    if (lab === 'HGT1 / HGT2 / DHGT') hdr.h = nums(L[i], 0, 60)[0];
    if (lab === 'END OF HEADER') break;
  }
  return { hdr, next: i };
}
// The five-character values of a map line, added to the current latitude row until it holds nlon values.
function addValues(line, rows, nlon) {
  for (let k = 0; k + 5 <= line.length && rows.length < nlon; k += 5) rows.push(Number(line.slice(k, k + 5)));
}
// One line of a map body: a new map, its epoch, a new latitude row, the end of a map, or values for the current row.
function readMapLine(line, st, nlon) {
  const lab = line.slice(60).trim();
  if (lab === 'START OF TEC MAP') st.cur = { grid: {} };
  else if (!st.cur) return;
  else if (lab === 'EPOCH OF CURRENT MAP') { const v = nums(line, 0, 60); st.cur.t = Date.UTC(v[0], v[1] - 1, v[2], v[3], v[4], v[5]); }
  else if (lab === 'LAT/LON1/LON2/DLON/H') { st.rows = []; st.cur.grid[Number(line.slice(2, 8))] = st.rows; }
  else if (lab === 'END OF TEC MAP') { st.maps.push(st.cur); st.cur = null; }
  else if (st.rows && st.rows.length < nlon) addValues(line, st.rows, nlon);
}
function readIonex(file) {
  const L = fs.readFileSync(file, 'utf8').split(/\r?\n/), { hdr, next } = readHeader(L);
  const nlon = Math.round((hdr.lon[1] - hdr.lon[0]) / hdr.lon[2]) + 1, st = { maps: [], cur: null, rows: null };
  for (let i = next; i < L.length && L[i].slice(60).trim() !== 'START OF RMS MAP'; i++) readMapLine(L[i], st, nlon);
  return { hdr, nlon, maps: st.maps };
}
const files = ['uqrg0020.15i', 'uqrg0030.15i'].map(f => readIonex(path.join(dir, f)));
const hdr = files[0].hdr, scale = Math.pow(10, hdr.exp), maps = files.flatMap(f => f.maps).sort((a, b) => a.t - b.t);
function tecAt(m, lat, lon) {
  const la0 = Math.floor(lat / 2.5) * 2.5, lo0 = Math.floor(lon / 5) * 5, a = (lat - la0) / 2.5, b = (lon - lo0) / 5;
  const v = (la, lo) => { const r = m.grid[la]; const j = Math.round((((lo + 180) % 360 + 360) % 360) / 5) % 72; const x = r[j]; if (x === 9999) throw new Error('gap'); return x * scale; };
  return (1 - a) * ((1 - b) * v(la0, lo0) + b * v(la0, lo0 + 5)) + a * ((1 - b) * v(la0 + 2.5, lo0) + b * v(la0 + 2.5, lo0 + 5));
}
function tecInterp(lat, lon, ms) {
  let k = maps.findIndex(m => m.t > ms); if (k <= 0) throw new Error('time outside maps');
  const A0 = maps[k - 1], B0 = maps[k], w = (ms - A0.t) / (B0.t - A0.t);
  return (1 - w) * tecAt(A0, lat, lon) + w * tecAt(B0, lat, lon);
}
const LAT = 40.35, LON = -74.65, H = hdr.h, FMHZ = 144;
function oneWayDeg(ms, year) {
  const jd = A.julian(ms), p = A.topo(A.moonVec(jd), A.gmstDeg(jd), LAT, LON);
  if (p.el <= 5) return null;
  const px = F.pierce(LAT, LON, p.az, p.el, H), tec = tecInterp(px.lat, px.lon, ms) / px.cosChi;
  const msB = year ? Date.UTC(year, 0, 2) : ms, b = F.bParallel(px, msB);
  return { el: p.el, az: p.az, vtec: tecInterp(px.lat, px.lon, ms), slant: tec, deg: F.rotationRad(FMHZ, tec, b.bpar) * 180 / Math.PI };
}
console.log('UTC        Moon el  vTEC   echo rotation at 144 MHz (2 x one-way, deg)  [2025 field]');
const t0 = Date.UTC(2015, 0, 2, 21, 0), out = [];
for (let ms = t0; ms <= Date.UTC(2015, 0, 3, 10, 0); ms += 30 * 60000) {
  const r = oneWayDeg(ms), r25 = oneWayDeg(ms, 2025); if (!r) continue;
  out.push({ ms, echo: 2 * r.deg });
  console.log(new Date(ms).toISOString().slice(5, 16).replace('T', ' '), r.el.toFixed(1).padStart(6), r.vtec.toFixed(1).padStart(6), (2 * r.deg).toFixed(0).padStart(8), ('[' + (2 * r25.deg).toFixed(0) + ']').padStart(10));
}
const at = h => { const ms = Date.UTC(2015, 0, 2, 0, 0) + h * 3600e3; const r = oneWayDeg(ms); return r ? 2 * r.deg : NaN; };
console.log('\nModel change in echo rotation at 144 MHz:');
for (const [a, b] of [[22, 27], [22.5, 27.5], [23, 28], [23, 28.5], [28, 31]]) console.log('  ' + ((a % 24) + '').padStart(4) + ' to ' + ((b % 24) + '').padStart(4) + ' UTC: ' + (at(b) - at(a)).toFixed(0) + ' deg');
console.log('Measured (Taylor): about 1080 deg fall over five hours after sunset; only slight change after 0400 UTC.');
// --extract <out.json>: save the part of the maps the test needs (25-55 N, 95-55 W, 20:00 on 2 Jan to 11:00 on 3 Jan UTC)
const ei = process.argv.indexOf('--extract');
if (ei > 0) {
  const lats = [], lons = []; for (let la = 25; la <= 55; la += 2.5) lats.push(la); for (let lo = -95; lo <= -55; lo += 5) lons.push(lo);
  const sel = maps.filter(m => m.t >= Date.UTC(2015, 0, 2, 20) && m.t <= Date.UTC(2015, 0, 3, 11)).filter((m, k, a) => k === 0 || m.t !== a[k - 1].t);
  const outj = { source: 'UPC-IonSAT rapid GIM (uqrg0020.15i, uqrg0030.15i), https://chapman.upc.es/tomion/rapid/2015/', shellKm: H, unit: 'TECU',
    lats, lons, maps: sel.map(m => ({ t: m.t, tec: lats.map(la => lons.map(lo => Math.round(tecAt(m, la, lo) * 10) / 10)) })) };
  fs.writeFileSync(process.argv[ei + 1], JSON.stringify(outj)); console.log('wrote', sel.length, 'maps');
}
