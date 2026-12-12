// Echo model checks (js/echo.js): Moon brightness profile, libration spread, beam and spreading losses.
// Sources: Taylor, "Frequency-Dependent Characteristics of the EME Path" (2010), https://wsjt.sourceforge.io/EME2010_K1JT.pdf
// (text, Figure 2, Figure 8 and the Conclusions table); IAU WGCCRE 2009 via NAIF pck00010.tpc; W5LUA (2021) for station sizes.
const E = require('../js/echo.js'), L = require('../js/link.js'), AT = require('../js/atmos.js');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : '')); if (!ok) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- Brightness across the disk (Taylor 2010, Fig. 2 from Hagfors 1970; the text gives the half-power radii) ----
check('half the echo power comes from inside 14 % of the radius at 430 MHz (Taylor 2010 text)', near(E.radiusFor(430, 0.5), 0.14, 0.012), E.radiusFor(430, 0.5).toFixed(3));
check('... 19 % at 1.3 GHz', near(E.radiusFor(1300, 0.5), 0.19, 0.012), E.radiusFor(1300, 0.5).toFixed(3));
check('... 33 % at 8 GHz', near(E.radiusFor(8000, 0.5), 0.33, 0.015), E.radiusFor(8000, 0.5).toFixed(3));
check('below 430 MHz the profile is held (Burns 1968: nearly independent of wavelength above 68 cm)', E.radiusFor(144, 0.5) === E.radiusFor(430, 0.5));
check('every profile rises from 0 to 1 and is never darker at the limb than a uniform disk', [144, 1296, 10368, 24048, 77184].every(f => {
  const c = E.profile(f); return c[0] === 0 && c[c.length - 1] === 1 && c.every((v, k) => k === 0 || (v >= c[k - 1] && v >= (k / (c.length - 1)) ** 2 - 1e-12));
}));

// ---- Libration: Taylor's table gives limb-to-limb spreads for self-echoes at latitude 40 deg, max 295 Hz and median 156 Hz at 10368 MHz ----
const sweep = (lat, lon, y) => { const v = []; for (let t = Date.UTC(y, 0, 1); t < Date.UTC(y + 1, 0, 1); t += 20 * 60000) if (E.librationVec(t, lat, lon).el > 0) v.push(2 * E.dopplerHalfHz(1000, t, { lat, lon })); return v.sort((a, b) => a - b); };
const s40 = sweep(40.35, -74.66, 2010), max40 = s40[s40.length - 1], med40 = s40[s40.length >> 1];
check('maximum self-echo spread at 40 deg latitude matches Taylor (295 Hz at 10368 MHz = 28.5 Hz/GHz) within 5 %', Math.abs(max40 / 28.45 - 1) < 0.05, max40.toFixed(1) + ' Hz/GHz');
check('median spread is within 15 % of Taylor\'s (156 Hz at 10368 MHz = 15.0 Hz/GHz)', Math.abs(med40 / 15.05 - 1) < 0.15, med40.toFixed(1) + ' Hz/GHz, ' + ((med40 / 15.05 - 1) * 100).toFixed(0) + ' %');
let minAug7 = 1e9; for (let t = Date.UTC(2010, 7, 7); t < Date.UTC(2010, 7, 8); t += 5 * 60000) if (E.librationVec(t, 40.35, -74.66).el > 0) minAug7 = Math.min(minAug7, 2 * E.dopplerHalfHz(1000, t, { lat: 40.35, lon: -74.66 }));
check('the deep libration minimum Taylor shows at K1JT on 7 Aug 2010 (Fig. 4) is reproduced (under 1 Hz at 1 GHz)', minAug7 < 1, minAug7.toFixed(2) + ' Hz');
check('Moon spin period from the IAU rate is 27.32 days', near(2 * Math.PI / E.SPIN / 86400, 27.3217, 0.001));
const p0 = E.moonPoleJ2000(2451545), dec0 = Math.asin(p0[2]) * 180 / Math.PI;
check('lunar pole at J2000 is near the IAU mean value (Dec 66.54 + periodic terms of up to 1.6 deg)', Math.abs(dec0 - 66.54) < 1.7, dec0.toFixed(2) + ' deg');
const t0 = Date.UTC(2026, 0, 15, 3), a = { lat: 52, lon: -1 }, b = { lat: -33.9, lon: 18.4 };
check('a two-station spread is the vector sum: between the two self-echo values\' mean and their sum', (() => { const fa = E.dopplerHalfHz(1000, t0, a), fb = E.dopplerHalfHz(1000, t0, b), fab = E.dopplerHalfHz(1000, t0, a, b); return fab <= (fa + fb) / 2 + 1e-9 && fab >= Math.abs(fa - fb) / 2 - 1e-9; })());

// ---- Width of the echo spectrum against Taylor's measurements (Fig. 8, lines read from the graph: w50 = 0.20, w10 = 0.59 of the limb-to-limb spread) ----
const w = f => E.acfWidths(E.spectrum(f));
check('432 MHz: modelled w50 within 15 % of the measured 0.20 of the limb-to-limb spread', Math.abs(w(432).w50 / 0.20 - 1) < 0.15, w(432).w50.toFixed(3));
check('432 MHz: modelled w10 within 15 % of the measured 0.59', Math.abs(w(432).w10 / 0.59 - 1) < 0.15, w(432).w10.toFixed(3));
check('1296-2302 MHz: modelled widths are wider than measured, by under 40 % (errs toward more spreading loss)', [1296, 2302].every(f => w(f).w50 >= 0.20 && w(f).w50 < 0.28 && w(f).w10 >= 0.59 && w(f).w10 < 0.83),
  [1296, 2302].map(f => f + ': ' + w(f).w50.toFixed(2) + '/' + w(f).w10.toFixed(2)).join(', '));

// ---- Losses ----
const sp = E.spectrum(10368);
check('spectrum sums to 1', near(sp.reduce((s, v) => s + v, 0), 1, 1e-9));
check('no spreading loss when the bandwidth covers the whole spread', E.spreadLossDb(sp, 50, 100) === 0 && E.spreadLossDb(sp, 0, 2.7) === 0);
check('spreading loss grows as the bandwidth narrows', E.spreadLossDb(sp, 100, 2.7) > E.spreadLossDb(sp, 100, 50) && E.spreadLossDb(sp, 100, 50) > 0);
check('a beam much wider than the Moon misses nothing (2 m Yagi array, 15 deg)', E.beamLossDb(144, 15.4, 15.4) < 0.005);
check('a beam as wide as the Moon misses about 1-2 dB of a 24 GHz echo (2.4 m dish, 0.36 deg)', E.beamLossDb(24048, 0.36, 0.36) > 1 && E.beamLossDb(24048, 0.36, 0.36) < 3, E.beamLossDb(24048, 0.36, 0.36).toFixed(2) + ' dB');
check('holding the 8 GHz profile instead of extrapolating gives less beam loss (the extrapolation is the cautious choice)', E.beamLossDb(77184, 0.11, 0.11, 384400, { extrapolateAbove8: false }) < E.beamLossDb(77184, 0.11, 0.11));

// ---- W5LUA's 24, 47 and 77 GHz stations: with beam and spreading losses, the CW power the model needs should be close to what they run ----
// Moon 30 deg up at both ends, Handbook-style Ts, median libration at 40 deg latitude, SNR 3 dB in 50 Hz, two identical stations.
for (const f of [10368, 24048, 47088, 77184]) {
  const s = L.BASE[f], ts = L.NOISE[f].ts, f0 = med40 / 2 * f / 1000, spec = E.spectrum(f, { beamA: s.hpbw, beamB: s.hpbw });
  const extra = 2 * AT.slantDb(f, 30) + E.beamLossDb(f, s.hpbw, s.hpbw) + E.spreadLossDb(spec, f0, 50);
  const pw = 10 ** (L.reqPowerDbw(3, s.gain, s.gain, L.pathLossDb(f) + extra, ts, 50) / 10), old = 10 ** (L.reqPowerDbw(3, s.gain, s.gain, L.pathLossDb(f), ts, 50) / 10);
  if (f === 10368) { console.log('     info: 10368 MHz Handbook station (' + s.pw + ' W): needs ' + pw.toFixed(0) + ' W (was ' + old.toFixed(0) + ' W without atmosphere, beam and spread)'); continue; }
  // Before this model the planner was 4-66 times optimistic here. CW in 50 Hz is a harsh test at mm-waves, where operators use wide digital modes with averaging.
  check(f + ' MHz W5LUA station runs ' + s.pw + ' W: the model is now closer to that than before (' + old.toFixed(1) + ' W) and within a factor of 5', Math.abs(Math.log(pw / s.pw)) < Math.abs(Math.log(old / s.pw)) && pw > s.pw / 5 && pw < s.pw * 5, pw.toFixed(0) + ' W, losses ' + extra.toFixed(1) + ' dB');
}

if (fails) { console.log(fails + ' FAILED'); process.exit(1); } else console.log('All echo tests passed');
