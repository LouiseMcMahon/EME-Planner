// Tests for js/prop.js (ground reflection, rain, cloud, fading, pointing, polarisation), the WSJT-X modes in js/link.js and the
// radio refraction in js/astro.js, each against numbers printed in its source where the source gives any.
// Run: node test/prop-test.js
const P = require('../js/prop.js'), L = require('../js/link.js'), A = require('../js/astro.js'), E = require('../js/echo.js');
let fails = 0;
const ok = (c, msg, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + msg + (extra !== undefined ? ' (' + extra + ')' : '')); if (!c) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/* ---- ITU-R P.838-3: equations (2)-(3) against the Recommendation's own Table 5 ---- */
const T5 = { 1: [0.0000259, 0.9691, 0.0000308, 0.8592], 5: [0.0002162, 1.6969, 0.0002428, 1.5317], 10: [0.01217, 1.2571, 0.01129, 1.2156],
  20: [0.09164, 1.0568, 0.09611, 0.9847], 24: [0.1425, 1.0101, 0.1404, 0.9561], 30: [0.2403, 0.9485, 0.2291, 0.9129], 40: [0.4431, 0.8673, 0.4274, 0.8421] };
for (const [f, [kH, aH, kV, aV]] of Object.entries(T5)) {
  const c = P.rainCoeffs(+f);
  ok(near(c.kH / kH, 1, 0.005) && near(c.kV / kV, 1, 0.005) && near(c.aH, aH, 0.0006) && near(c.aV, aV, 0.0006), 'P.838-3 coefficients at ' + f + ' GHz match Table 5', c.kH.toPrecision(4) + ' ' + c.aH.toFixed(4) + ' ' + c.kV.toPrecision(4) + ' ' + c.aV.toFixed(4));
}
{ const ka = P.rainKAlpha(10, 90, 0), c = P.rainCoeffs(10); ok(near(ka.k, (c.kH + c.kV) / 2, 1e-12), 'P.838-3 eq (4): at the zenith k is the mean of kH and kV whatever the tilt'); }
{ const ka = P.rainKAlpha(10, 0, 0), c = P.rainCoeffs(10); ok(near(ka.k, c.kH, 1e-12) && near(ka.a, c.aH, 1e-12), 'P.838-3 eq (4)-(5): horizontal path, horizontal polarisation gives kH and alphaH'); }
ok(P.rainDb(432, 50, 20, 'h', 3, 0) === 0, 'no rain attenuation below 1 GHz (P.838 starts at 1 GHz)');
ok(near(P.slantKm(90, 0, 3), 3, 1e-9), 'slant path through a 3 km layer at the zenith is 3 km');
ok(near(P.slantKm(30, 0, 3), 6, 0.01), 'slant path at 30 deg is close to 3 km / sin 30', P.slantKm(30, 0, 3).toFixed(3));

/* ---- ITU-R P.840-9 cloud ---- */
{ const kl = P.cloudKl(30, 273.15); ok(kl > 0.5 && kl < 1.2, 'P.840 Kl at 30 GHz and 0 C is of order 1 (dB/km)/(g/m3)', kl.toFixed(3)); }
ok(P.cloudKL(77) > P.cloudKL(24) && P.cloudKL(24) > P.cloudKL(10), 'P.840 cloud absorption rises with frequency from 10 to 77 GHz');
ok(near(P.cloudDb(10368, 1, 90) * 2, P.cloudDb(10368, 1, 30), 1e-9), 'P.840 eq (11): cloud loss scales as 1/sin(elevation)');

/* ---- ground reflection ---- */
{ const fr = P.fresnel(144, 0.001, P.GROUNDS.medium); ok(near(fr.h.re, -1, 0.01) && near(fr.v.re, -1, 0.05), 'Fresnel coefficients tend to -1 at grazing incidence (both polarisations)'); }
{ // Brewster: |Gamma_v| has a minimum, |Gamma_h| does not
  let minV = 9, at = 0; for (let p = 0.5; p < 60; p += 0.5) { const v = Math.hypot(P.fresnel(144, p, P.GROUNDS.medium).v.re, P.fresnel(144, p, P.GROUNDS.medium).v.im); if (v < minV) { minV = v; at = p; } }
  ok(at > 10 && at < 25 && minV < 0.2, 'vertical polarisation has its Brewster minimum over medium dry ground (atan(1/sqrt(15)) = 14.5 deg)', at + ' deg, |G| ' + minV.toFixed(2));
}
ok(near(P.firstLobeDeg(144, 4 * 299.792458 / 144), 3.58, 0.01), 'first lobe: sin(psi) = lambda / 4h (OZ1RH, after Proc. IRE 1955)');
/* OZ1RH "Ground gain and radiation angle at VHF" table (Terrain Analyzer, a 2M18 Yagi, about +-13 deg beam, boom level, flat ground):
 * height -> [ground gain dB, angle of maximum deg]. Ours: two-ray with the same pattern, boom at 0 deg, medium dry ground.
 * Ground gain as OZ1RH defines it (total gain minus free-space peak gain) includes the antenna pattern at that angle. */
const OZ = { 1: [2.6, 11], 2: [4.8, 7], 3: [5.3, 4.5], 4: [5.4, 3.75], 5: [5.5, 3], 10: [5.2, 1.5] };
const lam144 = 299.792458 / 144;
for (const [n, [g, ang]] of Object.entries(OZ)) {
  let best = { db: -99, el: 0 };
  for (let el = 0.05; el < 40; el += 0.05) { const r = P.groundGain({ f: 144, el, hM: n * lam144, ground: 'medium', pol: 'h', beam: 26, aimEl: 0 }); const db = r.db + 10 * Math.log10(P.beamRel(el, 26)); if (db > best.db) best = { db, el }; }
  ok(near(best.db, g, 1.0) && near(best.el, ang, Math.max(0.6, 0.25 * ang)), 'ground gain at ' + n + ' wavelengths agrees with OZ1RH (' + g + ' dB at ' + ang + ' deg) within 1 dB', best.db.toFixed(1) + ' dB at ' + best.el.toFixed(1) + ' deg');
}
{ const r = P.groundGain({ f: 432, el: 3, hM: 6, ground: 'medium', pol: 'h', beam: 10.5 }); ok(r && r.db > -40 && r.db < 6.1, 'tracking antenna: ground factor stays between a null and +6 dB', r.db.toFixed(2)); }
{ const smooth = P.groundGain({ f: 432, el: 1.66, hM: 6, ground: 'wet', pol: 'h', beam: 30, aimEl: 0 }), rough = P.groundGain({ f: 432, el: 1.66, hM: 6, ground: 'wet', pol: 'h', beam: 30, aimEl: 0, roughM: 1.0 });
  ok(rough.db < smooth.db && rough.rho < 0.9, 'roughness reduces the ground gain at the first lobe', smooth.db.toFixed(1) + ' -> ' + rough.db.toFixed(1) + ' dB'); }
{ const g = P.groundGain({ f: 10368, el: 10, hM: 3, ground: 'medium', pol: 'c', beam: 1 }); ok(Math.abs(g.db) < 0.3, 'a 1 deg dish beam at 10 deg elevation sees almost no ground reflection', g.db.toFixed(3)); }
ok(P.groundNoiseK({ f: 144, el: 0, ground: 'medium', pol: 'h', beam: 15 }) < 1, 'beam half below the horizon at grazing incidence: ground reflects the sky, adds little noise');
ok(P.groundNoiseK({ f: 144, el: 30, ground: 'medium', pol: 'h', beam: 15 }) < 0.01, 'no ground noise once the beam is well above the horizon');
ok(near(P.erfc(0), 1, 1e-6) && near(P.erfc(1), 0.157299, 1e-6), 'erfc against tabulated values');

/* ---- pointing and fading ---- */
ok(near(P.pointingLossDb(5, 10), 3.01, 0.01), 'pointing error of half the beamwidth costs 3 dB (Gaussian beam)', P.pointingLossDb(5, 10).toFixed(3));
ok(near(P.fadeAllowanceDb(1, 0.9), -10 * Math.log10(-Math.log(0.9)), 1e-3), 'one Rayleigh look: 90 % of the time above 9.8 dB below the mean (exponential distribution)', P.fadeAllowanceDb(1, 0.9).toFixed(2));
ok(P.fadeAllowanceDb(100) < 0.7 && P.fadeAllowanceDb(10) < P.fadeAllowanceDb(2), 'more independent looks, less fading allowance');
ok(near(P.gammaP(3, 2), 0.3233235838, 1e-8), 'regularised incomplete gamma P(3,2) against its closed form');

/* ---- polarisation: Handbook 30.11.1 "the net polarization shift from A to C is thetaF + thetaS, while that from C to A is thetaF - thetaS" ---- */
{ const m = P.polMismatch(45, 20, 25); ok(m.toPartner === 0 && m.fromPartner === 90, 'Faraday 45 deg and spatial offset 45 deg: one direction lines up, the other is crossed (Handbook: "apparent one-way propagation")', JSON.stringify(m)); }
{ const m = P.polMismatch(30, 0, 0); ok(Math.abs(m.toPartner) === 30 && Math.abs(m.fromPartner) === 30 && m.echo === 0, 'spatial offset alone: same loss both ways, none on your own echo'); }
{ const m = P.polMismatch(0, 60, 0); ok(m.echo === -60 && m.toPartner === 60, 'own echo rotates by twice your one-way Faraday rotation (folded to +-90)', JSON.stringify(m)); }

/* ---- WSJT-X modes ---- */
const md = id => L.MODES.find(m => m.id === id);
ok(near(md('q65-60a').snr - 10 * Math.log10(2500 / md('q65-60a').bw), -27.6, 1e-9), 'Q65-60A threshold converts back to -27.6 dB in 2500 Hz (WSJT-X Table 7)');
ok(near(md('q65-60e').bw / md('q65-60a').bw, 16, 0.01), 'Q65 submode E spacing is 16 times A (WSJT-X 18.2.7)');
ok(near(md('q65-120a').bw, 0.75, 0.001) && near(md('q65-30b').bw, 6.666, 0.001), 'Q65 spacings match WSJT-X Table 9 (120A 0.75 Hz, 30B 6.67 Hz)');
{ const hb = L.JT65A.snr + 10 * Math.log10(L.JT65A.bw / 2500); ok(near(hb, -25, 1.05), 'cross-check: our Handbook-derived JT65A threshold (' + hb.toFixed(1) + ' dB in 2500 Hz) is within 1 dB of WSJT-X Table 7 (-25 dB)'); }
/* Cross-check with the WSJT-X guide's band advice: with the median libration of 2010 at 40 N, the recommended submode keeps our spreading
 * loss under 1 dB up to 1296 MHz. Above that our one-tone-spacing window charges more (data.html records this as a disagreement). */
{ const me = { lat: 40, lon: -75 }, hs = []; for (let t = Date.UTC(2010, 0, 1); t < Date.UTC(2011, 0, 1); t += 7 * 3600e3) hs.push(E.dopplerHalfHz(1, t, me)); hs.sort((a, b) => a - b);
  const med = hs[hs.length >> 1], lossAt = f => { const b = L.BASE[L.nearestBand(f, L.BASE)]; return E.spreadLossDb(E.spectrum(f, { beamA: b.hpbw, beamB: b.hpbw }), med * f, md(L.Q65_ADVICE[f]).bw); };
  for (const f of [50, 144, 432, 1296]) ok(lossAt(f) < 1, 'WSJT-X advice ' + md(L.Q65_ADVICE[f]).name + ' at ' + f + ' MHz: our spreading loss under 1 dB', lossAt(f).toFixed(2) + ' dB');
  for (const f of [2304, 3400, 5760, 10368, 24048]) console.log('     info: WSJT-X advice ' + md(L.Q65_ADVICE[f]).name + ' at ' + f + ' MHz: our spreading loss ' + lossAt(f).toFixed(1) + ' dB');
}

/* ---- radio refraction: ITU-R P.834-9 eq (14) against the same Recommendation's Table 1 (measured averages) ---- */
ok(near(A.refractionDeg(0, 0), 1 / 1.728, 1e-9), 'P.834 eq (14) at the horizon, sea level: 0.579 deg', A.refractionDeg(0, 0).toFixed(3));
// Table 1: elevation -> [polar continental, temperate continental, temperate maritime, tropical maritime] (null = not given)
const T1 = { 1: [0.45, null, null, 0.65], 2: [0.32, 0.36, 0.38, 0.47], 4: [0.21, 0.25, 0.26, 0.27], 10: [0.10, 0.11, 0.12, 0.14], 20: [null, 0.05, 0.06, null], 30: [null, 0.03, 0.04, null] };
for (const [el, row] of Object.entries(T1)) {
  const v = row.filter(x => x !== null), lo = Math.min(...v), hi = Math.max(...v), r = A.refractionDeg(+el, 0);
  ok(r >= lo - 0.025 && r <= hi + 0.01, 'P.834 eq (14) at ' + el + ' deg is within 0.025 deg of the measured range in Table 1 (' + lo + '-' + hi + ')', r.toFixed(3));
}
{ const sae = h => 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * Math.PI / 180) / 60;   // Saemundsson (optical), degrees
  // water vapour bends radio waves more than light, most near the horizon: radio should be above optical, by 10-25 % at 2-5 deg
  for (const el of [2, 5]) { const q = A.refractionDeg(el, 0) / sae(el); ok(q > 1.05 && q < 1.3, 'radio refraction at ' + el + ' deg is 5-30 % more than the optical (Saemundsson) value', (A.refractionDeg(el, 0) * 60).toFixed(2) + "' vs " + (sae(el) * 60).toFixed(2) + "'"); }
  ok(near(A.refractionDeg(10, 0) / sae(10), 1, 0.05), 'radio refraction at 10 deg within 5 % of the optical value', (A.refractionDeg(10, 0) * 60).toFixed(2) + "' vs " + (sae(10) * 60).toFixed(2) + "'"); }
ok(A.refractionDeg(2, 1) < A.refractionDeg(2, 0), 'refraction is smaller from a higher station');

console.log(fails ? fails + ' FAILED' : 'All propagation tests passed');
process.exit(fails ? 1 : 0);
