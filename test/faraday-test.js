// Faraday rotation prototype: physics constant, geometry, ionosphere interpolation, plausibility against real GloTEC maps
const fs = require('fs'), path = require('path'), F = require('../js/faraday.js'), A = require('../js/astro.js');
let fails = 0; const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' (' + d + ')' : '')); if (!ok) fails++; };
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'glotec-fixture.json'), 'utf8')), io = new F.Iono(fx);
check('rotation constant from CODATA values is the textbook 2.365e4 (SI)', Math.abs(F.K / 2.365e4 - 1) < 0.001, F.K.toExponential(4));
{ const a = F.rotationRad(144, 20, 3e-5), b = F.rotationRad(432, 20, 3e-5); check('rotation scales as 1/f^2 (144 vs 432 MHz is 9 to 1, as Taylor measured)', Math.abs(a / b - 9) < 1e-9); }
{ const p = F.pierce(52, -2, 123, 90, 350); check('overhead ray pierces the shell right above the station, path = shell height', Math.abs(p.lat - 52) < 1e-6 && Math.abs(p.lon + 2) < 1e-6 && Math.abs(p.cosChi - 1) < 1e-9 && Math.abs(p.pathKm - 350) < 1e-6); }
{ const p = F.pierce(52, -2, 180, 10, 350); check('low southward ray pierces well to the south, more slanted', p.lat < 48 && p.cosChi < 0.5 && p.pathKm > 1000, 'lat ' + p.lat.toFixed(1) + ', 1/cos ' + (1 / p.cosChi).toFixed(2)); }
{ const p = F.pierce(52, -2, 90, 30, 350), b = F.bParallel(p, Date.UTC(2026, 11, 12)); check('B parallel is no larger than the total field and the field is a few tens of microtesla', Math.abs(b.bpar) <= b.total + 1e-12 && b.total > 2e-5 && b.total < 7e-5, (b.total * 1e6).toFixed(1) + ' uT'); }
{ const p = F.pierce(52, -2, 0, 90, 350), b = F.bParallel(p, Date.UTC(2026, 11, 12)); check('vertical ray in the northern hemisphere travels against the (downward) field: B parallel negative', b.bpar < 0, (b.bpar * 1e6).toFixed(1) + ' uT'); }
// ionosphere interpolation: constant synthetic map returns its value; real fixture is in a sane range and flags real/persistence
{ const flat = new F.Iono({ grid: fx.grid, scale: 10, latest: 1e12, fetched: 1e12, maps: [{ t: 1e12 - 3 * 3600e3, tec: new Array(5184).fill(200), hm: new Array(5184).fill(300) }, { t: 1e12, tec: new Array(5184).fill(200), hm: new Array(5184).fill(300) }] });
  const v = flat.at(52, -2, 1e12 - 1800e3); check('constant synthetic map returns exactly its TEC (20 TECU) and height', Math.abs(v.tecu - 20) < 1e-9 && Math.abs(v.hmKm - 300) < 1e-9 && v.real); }
{ const day = 86400000, t = fx.latest, a = io.at(52, -2, t), b = io.at(52, -2, t + 3 * day), c = io.at(52, -2, t + 3 * day + 6 * 3600e3); check('the same UT time on another day gives the same map (persistence) and is flagged as not real', Math.abs(a.tecu - b.tecu) < 1e-9 && a.real && !b.real && b.tecu !== c.tecu); }
{ const t = fx.latest, a = io.at(52, -2, t - 6 * 3600e3); const lo = io.at(52, -2, fx.maps[0].t), hi = io.at(52, -2, fx.maps[1].t); check('time interpolation lies between the two real maps', a.tecu >= Math.min(lo.tecu, hi.tecu) - 1e-9 && a.tecu <= Math.max(lo.tecu, hi.tecu) + 1e-9); }
{ const west = io.at(0, 179.9, fx.latest), east = io.at(0, -179.9, fx.latest); check('longitude wraps across the date line without a jump', Math.abs(west.tecu - east.tecu) < 6, west.tecu.toFixed(1) + ' / ' + east.tecu.toFixed(1)); }
// real map, real Moon: plausible numbers (vertical TEC a few to a few tens of TECU, 144 MHz turns many times, 1296 MHz under a few tens of degrees)
{ const t = fx.latest, jd = A.julian(t), gm = A.gmstDeg(jd), tm = A.topo(A.moonVec(jd), gm, 52.38, -2), r144 = F.rotation(io, { lat: 52.38, lon: -2, az: tm.az, el: tm.el }, t, 144), r432 = F.rotation(io, { lat: 52.38, lon: -2, az: tm.az, el: tm.el }, t, 432), r1296 = F.rotation(io, { lat: 52.38, lon: -2, az: tm.az, el: tm.el }, t, 1296);
  check('Moon is up for the real-map check', tm.el > 5, 'el ' + tm.el.toFixed(0));
  check('plausible magnitudes from the real map: 144 MHz a turn or more, 432 MHz tens of degrees, 1296 MHz a few degrees', Math.abs(r144.deg) > 200 && Math.abs(r144.deg) < 5000 && Math.abs(r432.deg) > 10 && Math.abs(r432.deg) < 600 && Math.abs(r1296.deg) < 100, [r144, r432, r1296].map(r => r.deg.toFixed(0)).join(' / ') + ' deg');
  check('rotation at 432 is one ninth of that at 144', Math.abs(r144.deg / r432.deg - 9) < 1e-6); }
check('too-low ray returns no estimate', F.rotation(io, { lat: 52, lon: -2, az: 180, el: 1 }, fx.latest, 432) === null);
// Against measurement: K1JT's echo polarisation, 2-3 January 2015, W2PU Princeton (Taylor, QEX Sep/Oct 2016, section 3.2):
// at 144 MHz the angle changed by about 1080 deg over the five hours after local sunset and only slightly after 0400 UTC.
// Ionosphere: a regional extract of the UPC-IonSAT 15-minute maps for that night (tools/taylor-faraday-check.js), single shell at 450 km.
{ const g = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'upc-gim-2015-01-02-princeton.json'), 'utf8'));
  const tecAt = (m, lat, lon) => { const fi = (lat - g.lats[0]) / 2.5, fj = (lon - g.lons[0]) / 5, i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j, v = m.tec;
    return (1 - a) * ((1 - b) * v[i][j] + b * v[i][j + 1]) + a * ((1 - b) * v[i + 1][j] + b * v[i + 1][j + 1]); };
  const tec = (lat, lon, ms) => { const k = g.maps.findIndex(m => m.t > ms), A0 = g.maps[k - 1], B0 = g.maps[k], w = (ms - A0.t) / (B0.t - A0.t); return (1 - w) * tecAt(A0, lat, lon) + w * tecAt(B0, lat, lon); };
  const echo = h => { const ms = Date.UTC(2015, 0, 2) + h * 3600e3, jd = A.julian(ms), p = A.topo(A.moonVec(jd), A.gmstDeg(jd), 40.35, -74.65), px = F.pierce(40.35, -74.65, p.az, p.el, g.shellKm);
    return 2 * F.rotationRad(144, tec(px.lat, px.lon, ms) / px.cosChi, F.bParallel(px, ms).bpar) * 180 / Math.PI; };
  const fall = Math.abs(echo(27) - echo(22)), late = Math.abs(echo(31) - echo(28));
  check('Taylor 2015: change in echo rotation at 144 MHz over the five hours after sunset is within 20 % of the measured 1080 deg', Math.abs(fall / 1080 - 1) < 0.2, fall.toFixed(0) + ' deg');
  check('Taylor 2015: only slight change after 0400 UTC (model under 100 deg from 04 to 07 UTC)', late < 100, late.toFixed(0) + ' deg'); }
{ const throws = f => { try { f(); return false; } catch (e) { return e instanceof TypeError; } };
  check('rotation refuses a missing or non-object position instead of a vague crash', throws(() => F.rotation({}, null, 0, 144)) && throws(() => F.rotation({}, undefined, 0, 144)) && throws(() => F.rotation({}, 5, 0, 144)));
  check('rotation still gives null for a Moon too low', F.rotation({}, { lat: 50, lon: 0, az: 90, el: 1 }, 0, 144) === null); }
if (fails) { console.log(fails + ' FAILED'); process.exit(1); } else console.log('All Faraday tests passed');
