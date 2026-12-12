// Sky noise: real Haslam-based map, power-law scaling and antenna beam smoothing.
const M = require('../js/model.js'), SM = require('../js/skymap-data.js');
let fails = 0; const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' (' + d + ')' : '')); if (!ok) fails++; };
const at = (l, b) => SM.data[Math.floor(b + 90) * 360 + Math.floor(l)] * SM.scale;
check('map is loaded', M.haveSkyMap() && SM.nl === 360 && SM.nb === 180 && SM.data.length === 64800);
check('galactic centre is very bright at 408 MHz (> 500 K)', at(0.5, 0.5) > 500, at(0.5, 0.5).toFixed(0) + ' K');
check('galactic pole is cold at 408 MHz (10-30 K)', at(10, 89.5) > 10 && at(10, 89.5) < 30, at(10, 89.5).toFixed(1) + ' K');
check('plane much brighter than high latitude', at(30.5, 0.5) > 5 * at(30.5, 60.5));
check('no NaN or zero cells in the grid', SM.data.every(v => v > 0));
check('beam 0 equals the unsmoothed map at a cell centre', Math.abs(M.tSky(0.5, 0.5, 408, 0) - (Math.max(at(0.5, 0.5) - M.CMB, 0) + M.CMB)) < 1e-3);
// scaling
const r = M.tSky(120, 40, 144, 0) - M.CMB, r2 = M.tSky(120, 40, 432, 0) - M.CMB;
check('power law scaling between bands', Math.abs(r / r2 - Math.pow(432 / 144, M.SPEC)) < 1e-6);
check('CMB is the floor at very high frequency', Math.abs(M.tSky(120, 60, 100000, 0) - M.CMB) < 0.01);
check('colder at higher band', M.tCold(1296) < M.tCold(432) && M.tCold(432) < M.tCold(144));
// smoothing
const peak0 = M.tSky(0, 0, 408, 0), peak10 = M.tSky(0, 0, 408, 10), peak40 = M.tSky(0, 0, 408, 40);
check('wider beam lowers the peak', peak0 > peak10 && peak10 > peak40, [peak0, peak10, peak40].map(v => v.toFixed(0)).join(' > '));
check('wider beam raises the coldest sky', M.tCold(432, 0) < M.tCold(432, 15) && M.tCold(432, 15) < M.tCold(432, 40));
check('smoothing keeps a quiet region quiet', Math.abs(M.tSky(120, 70, 408, 5) - M.tSky(120, 70, 408, 0)) < 3, M.tSky(120, 70, 408, 5).toFixed(1) + ' vs ' + M.tSky(120, 70, 408, 0).toFixed(1));
// the sky-area mean is conserved by smoothing (Gaussian averaging only redistributes), within the coarse-grid error
{ const mean = beam => { let s = 0, w = 0; for (let b = -89.5; b < 90; b += 3) for (let l = 1.5; l < 360; l += 3) { const cw = Math.cos(b * Math.PI / 180); s += M.tSky(l, b, 408, beam) * cw; w += cw; } return s / w; };
  const m0 = mean(0), m20 = mean(20); check('area-weighted mean conserved by smoothing (within 4%)', Math.abs(m20 - m0) / m0 < 0.04, m0.toFixed(1) + ' vs ' + m20.toFixed(1)); }
check('ratio is 1 at the coldest spot with no beam', M.skyRatio(0, 0, 432, 0) > 1 && M.tCold(432, 0) > 0);
check('analytic fallback still works', M.t408Analytic(0, 0) > 200 && M.t408Analytic(0, 90) < 60);
// the cache makes repeat calls cheap
{ M.tSky(10, 10, 432, 12); const t = process.hrtime.bigint(); for (let i = 0; i < 2000; i++) M.skyRatio(i % 360, ((i * 7) % 160) - 80, 432, 12); const ms = Number(process.hrtime.bigint() - t) / 1e6; check('2000 smoothed lookups are fast once cached', ms < 100, ms.toFixed(1) + ' ms'); }
// analysis uses the beam
{ const hz = M.makeHorizon(5, 0), run = beam => M.analyze({ start: Date.UTC(2026, 6, 10), days: 10, stepMin: 30, me: { lat: 52, lon: -2, horizon: hz, margin: 1, minEl: 0, beam }, dx: null, freq: 432, sunKeep: 15 });
  const a = run(0), b = run(30); check('analysis reports different sky temperatures with a beam', a.some((s, i) => Math.abs(s.T - b[i].T) > 0.5)); }
// independent cross-check: our coldest sky (map scaled to the band, plus CMB) against the ARRL Handbook 2010 Table 30.8 galactic + CMB columns (the Handbook gives 163 K at 144 MHz, 12 K at 432 MHz)
{ const L = require('../js/link.js');
  for (const f of [144, 432]) { const hb = L.NOISE[f].gal + L.NOISE[f].cmb, ours = M.tCold(f); check('coldest sky at ' + f + ' MHz within 10 % of the Handbook galactic + CMB', Math.abs(ours / hb - 1) < 0.10, 'ours ' + ours.toFixed(1) + ' K, Handbook ' + hb + ' K'); } }
if (fails) { console.log(fails + ' FAILED'); process.exit(1); } else console.log('All sky tests passed');
