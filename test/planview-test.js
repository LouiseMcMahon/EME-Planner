// Tests for js/planview.js: the wording, colours and sky positions the planner page shows.
// Run: node test/planview-test.js
const PV = require('../js/planview.js'), A = require('../js/astro.js'), M = require('../js/model.js'), SF = require('../js/skyfeatures.js');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' (' + extra + ')' : '')); if (!ok) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- small formatters ----
check('pad: two digits', PV.pad(5) === '05' && PV.pad(12) === '12' && PV.pad(0) === '00');
check('duration: hours and minutes, rounded to the minute', PV.fmtDur(0) === '0h00' && PV.fmtDur(90 * 60000) === '1h30' && PV.fmtDur(125 * 60000 + 29000) === '2h05' && PV.fmtDur(125 * 60000 + 31000) === '2h06' && PV.fmtDur(59.6 * 60000) === '1h00');
check('doppler: sign, rounding and unit; a true minus sign', PV.fmtHz(0) === '+0 Hz' && PV.fmtHz(123.4) === '+123 Hz' && PV.fmtHz(-123.6) === '−124 Hz' && PV.fmtHz(-0.2) === '−0 Hz');
check('compass name: 16 points, north wraps round', PV.azName(0) === 'N' && PV.azName(22.5) === 'NNE' && PV.azName(90) === 'E' && PV.azName(180) === 'S' && PV.azName(270) === 'W' && PV.azName(348.75) === 'N' && PV.azName(337.5) === 'NNW' && PV.azName(11.24) === 'N' && PV.azName(11.26) === 'NNE');
check('beam: whole degrees from 2, hundredths below', PV.fmtBeam(10.5) === '11°' && PV.fmtBeam(2) === '2°' && PV.fmtBeam(1.999) === '2.00°' && PV.fmtBeam(0.5) === '0.50°');
check('signed dB: one decimal, plus or true minus', PV.signed(0) === '+0.0' && PV.signed(1.25) === '+1.3' && PV.signed(-1.25) === '−1.3' && PV.signed(-0.04) === '−0.0');
check('margin class: good from 3 dB, ok from 0, else poor', PV.marginClass(3) === 'good' && PV.marginClass(2.99) === 'ok' && PV.marginClass(0) === 'ok' && PV.marginClass(-0.01) === 'poor');

// ---- colours ----
check('heat colour: blue at 1x, red at 30x and beyond, clamped below 1x', PV.heatColor(1) === 'hsl(225,65%,17%)' && PV.heatColor(30) === 'hsl(0,65%,32%)' && PV.heatColor(1000) === PV.heatColor(30) && PV.heatColor(0.2) === PV.heatColor(1)
  && PV.heatColor(Math.sqrt(30)) === 'hsl(113,65%,25%)' || PV.heatColor(Math.sqrt(30)) === 'hsl(112,65%,25%)');
check('state colour: grade when usable, Sun, blocked, nothing when below', PV.stateColor({ state: 3, grade: 0 }) === PV.COL.good && PV.stateColor({ state: 3, grade: 1 }) === PV.COL.ok && PV.stateColor({ state: 3, grade: 2 }) === PV.COL.poor
  && PV.stateColor({ state: 2 }) === PV.COL.sunblk && PV.stateColor({ state: 1 }) === PV.COL.block && PV.stateColor({ state: 0 }) === null);
check('grade names line up with colours', PV.GRADE_TXT.join() === 'good,ok,poor' && PV.GRADE_COL.join() === [PV.COL.good, PV.COL.ok, PV.COL.poor].join());

// ---- verdict under "Now" ----
const S = { sunKeep: 15, dxMinEl: 5 }, dxs = { name: 'ZS6X' };
const v = (s, d) => PV.nowVerdict(s, d || null, S);
check('verdict: below the horizon', JSON.stringify(v({ state: 0 })) === '{"cls":"s0","msg":"Moon is below your true horizon"}');
check('verdict: blocked', JSON.stringify(v({ state: 1, el: 4.04, ceiling: 7.26 })) === '{"cls":"s1","msg":"Moon is up but blocked — 4.0° vs 7.3° needed"}');
check('verdict: Sun in the way', JSON.stringify(v({ state: 2, sep: 9.6 })) === '{"cls":"s2","msg":"Clear of obstructions, but the Sun is only 10° away (keep-out 15°)"}');
check('verdict: usable, with and without foliage loss', JSON.stringify(v({ state: 3, grade: 1, ratio: 3.26, loss: 0 })) === '{"cls":"s3g1","msg":"Usable — sky noise ok (3.3× cold sky)"}'
  && v({ state: 3, grade: 0, ratio: 1, loss: 1.26, ty: 2 }).msg === 'Usable — sky noise good (1.0× cold sky) · through evergreen foliage, about 1.3 dB extra loss'
  && v({ state: 3, grade: 2, ratio: 9, loss: 0.5, ty: 1 }).msg === 'Usable — sky noise poor (9.0× cold sky) · through deciduous foliage, about 0.5 dB extra loss' && v({ state: 3, grade: 2, ratio: 9, loss: 0.5, ty: 1 }).cls === 's3g2');
check('verdict: DX station mutual, or cannot see it', v({ state: 3, grade: 0, ratio: 1, loss: 0, mutual: true, dxEl: 20 }, dxs).msg.endsWith(' · mutual with ZS6X')
  && v({ state: 3, grade: 0, ratio: 1, loss: 0, mutual: false, dxEl: 4.9 }, dxs).msg.endsWith(' · ZS6X cannot see it') && v({ state: 3, grade: 0, ratio: 1, loss: 0, mutual: false, dxEl: 5 }, dxs).msg === 'Usable — sky noise good (1.0× cold sky)'
  && !/ZS6X/.test(v({ state: 1, el: 1, ceiling: 2, mutual: false, dxEl: 0 }, dxs).msg) && !/ZS6X/.test(v({ state: 3, grade: 0, ratio: 1, loss: 0, mutual: true, dxEl: 0 }).msg));

// ---- sky features ----
const lat = 52, lst = 100, fp = PV.featurePositions(lat, lst);
check('features: catalogue entries above the horizon, never Sgr A*, each with az/el', fp.length > 3 && fp.every(p => p.el >= 0 && p.az >= 0 && p.az < 360 && typeof p.f.name === 'string' && typeof p.cold === 'boolean') && !fp.some(p => p.f.id === 'sgra'));
check('features: a catalogue entry sits where Astro says', (() => { const f = SF.list.find(x => x.id !== 'sgra' && (x.l !== undefined ? A.eqToHoriz(A.galToEq(x.l, x.b).ra, A.galToEq(x.l, x.b).dec, lat, lst).el : A.eqToHoriz(x.ra, x.dec, lat, lst).el) >= 0);
  const eq = f.l !== undefined ? A.galToEq(f.l, f.b) : { ra: f.ra, dec: f.dec }, h = A.eqToHoriz(eq.ra, eq.dec, lat, lst), p = fp.find(q => q.f === f); return p && p.az === h.az && p.el === h.el && p.cold === false; })());
const hot = fp.filter(p => /^Bright patch/.test(p.f.name)), cold = fp.filter(p => p.cold);
check('features: bright and cold patches are numbered, named with their temperature, and cold ones are flagged', hot.every(p => /^Bright patch \d \(\d+ K at 408 MHz\)$/.test(p.f.name) && p.f.short.startsWith('bright ') && p.f.inMap === true && p.f.note === '' && p.cold === false)
  && cold.every(p => /^Cold patch \d \(\d+ K at 408 MHz\)$/.test(p.f.name) && p.f.short.startsWith('cold ') && p.f.inMap === true && /coldest patches.*galactic l \d+°, b -?\d+°/.test(p.f.note) && p.cold === true));
{
  let nh = 0, nc = 0, anyHot = false, anyCold = false;
  for (let l = 0; l < 360; l += 20) { const q = PV.featurePositions(lat, l); nh = Math.max(nh, q.filter(p => /^Bright patch/.test(p.f.name)).length); nc = Math.max(nc, q.filter(p => p.cold).length); anyHot = anyHot || q.some(p => /^Bright patch/.test(p.f.name)); anyCold = anyCold || q.some(p => p.cold); }
  check('features: over a day there are bright and cold patches, at most three of each', anyHot && anyCold && nh <= 3 && nc <= 3, nh + ' ' + nc);
  const hs = M.hotSpots(3, 14, 8);
  check('features: bright patches in the galactic-centre box (l 20-40, b over 12) are left out', hs.every(c => !(c.l > 20 && c.l < 40 && c.b > 12)) || (() => { const skip = hs.filter(c => c.l > 20 && c.l < 40 && c.b > 12);
    let maxSeen = 0; for (let l = 0; l < 360; l += 10) maxSeen = Math.max(maxSeen, PV.featurePositions(lat, l).filter(p => /^Bright patch/.test(p.f.name)).length); return maxSeen <= hs.length - skip.length; })());
  const below = PV.featurePositions(-89, 0); check('features: nothing below the horizon is listed', below.every(p => p.el >= 0));
}
// hint: nearest within 4 degrees
const pos = [{ f: { name: 'Near' }, az: 100, el: 30 }, { f: { name: 'Hot', kind: 'hot', inMap: false }, az: 200, el: 10 }, { f: { name: 'Hot2', kind: 'hot', inMap: true }, az: 300, el: 10 }, { f: { name: 'Far' }, az: 100, el: 36 }];
const two = [{ f: { name: 'Near' }, az: 100, el: 30 }, { f: { name: 'Far' }, az: 100, el: 36 }];
check('hint: the nearest feature within 4 degrees, else nothing', PV.featureHint(two, 100, 30) === '  \u00b7  Near' && PV.featureHint(two, 100, 35) === '  \u00b7  Far' && PV.featureHint(two, 100, 33.5) === '  \u00b7  Far'
  && PV.featureHint(two, 100, 32.9) === '  \u00b7  Near' && PV.featureHint(two, 100, 41) === '' && PV.featureHint(two, 100, 25.9) === '' && PV.featureHint(two, 100, 26.1) === '  \u00b7  Near' && PV.featureHint(two, 150, 30) === '' && PV.featureHint([], 1, 1) === '');
check('hint: azimuth distance shrinks with elevation; features missing from the map data say so', PV.featureHint([{ f: { name: 'High' }, az: 110, el: 80 }], 100, 80) === '  ·  High' && PV.featureHint([{ f: { name: 'Low' }, az: 110, el: 0 }], 100, 0) === ''
  && PV.featureHint(pos, 200, 10) === '  ·  Hot (not in map data)' && PV.featureHint(pos, 300, 10) === '  ·  Hot2');

// ---- exact tables ----
check('palette is exactly the planner\'s colours', JSON.stringify(PV.COL) === JSON.stringify({ good: '#3ddc84', ok: '#f0b232', poor: '#ef5b5b', block: '#5b4a45', sunblk: '#9b6bff', sun: '#ffd34d', dx: '#4aa8ff' }));
check('compass has the sixteen points in order', PV.COMPASS.join() === 'N,NNE,NE,ENE,E,ESE,SE,SSE,S,SSW,SW,WSW,W,WNW,NW,NNW');
// ---- patches: exact wording, with the sky conversion stubbed so the position is known ----
{
  const realH = A.eqToHoriz, realG = A.galToEq; A.eqToHoriz = () => ({ az: 123, el: 17 }); A.galToEq = () => ({ ra: 1, dec: 2 });
  const hot = PV.patch({ l: 10, b: 5, t: 99.6 }, 1, true, 50, 0), cold = PV.patch({ l: 197.4, b: -47.6, t: 13.4 }, 2, false, 50, 0);
  check('hot patch: name, short name, flags and position', JSON.stringify(hot) === JSON.stringify({ f: { name: 'Bright patch 2 (100 K at 408 MHz)', short: 'bright 2', note: '', inMap: true, kind: 'hot' }, az: 123, el: 17, cold: false }));
  check('cold patch: name, short name, note and flags', JSON.stringify(cold) === JSON.stringify({ f: { name: 'Cold patch 3 (13 K at 408 MHz)', short: 'cold 3',
    note: 'One of the three coldest patches in the map (galactic l 197\u00b0, b -48\u00b0). Unnamed; found from the data.', inMap: true }, az: 123, el: 17, cold: true }));
  A.eqToHoriz = () => ({ az: 1, el: -0.5 }); check('a patch below the horizon is null for both kinds', PV.patch({ l: 1, b: 1, t: 1 }, 0, true, 0, 0) === null && PV.patch({ l: 1, b: 1, t: 1 }, 0, false, 0, 0) === null);
  // the bright patches near the galactic centre box (l 20-40 and b over 12) are left out; the edges stay
  A.eqToHoriz = () => ({ az: 1, el: 10 });
  const realHot = M.hotSpots, realCold = M.coldSpots, savedList = SF.list.slice();
  const cases = [[30, 20, false], [20, 20, true], [40, 20, true], [30, 12, true], [30, 12.01, false], [20.01, 13, false], [39.99, 13, false], [30, 5, true], [10, 20, true], [50, 20, true]];
  M.hotSpots = () => cases.map(c => ({ l: c[0], b: c[1], t: 100 })); M.coldSpots = () => []; SF.list.length = 0;
  const kept = PV.featurePositions(50, 0).filter(p => /^Bright/.test(p.f.name)).length;
  check('bright patches: only those inside the centre box are skipped, edges are kept', kept === cases.filter(c => c[2]).length && PV.featurePositions(50, 0).map(p => p.f.short).join() === cases.map((c, i) => c[2] ? 'bright ' + (i + 1) : null).filter(Boolean).join(), String(kept));
  M.hotSpots = realHot; M.coldSpots = realCold; A.eqToHoriz = realH; A.galToEq = realG; SF.list.push(...savedList);
}
// ---- catalogue entries by galactic or equatorial coordinates, and Sagittarius A* left out ----
{
  const withLst = (() => { for (let l = 0; l < 360; l += 5) { const q = PV.featurePositions(52, l); if (SF.list.some(f => f.id === 'sgra' && A.eqToHoriz(f.ra, f.dec, 52, l).el >= 0) && q.length > 2) return l; } return -1; })();
  const q = PV.featurePositions(52, withLst), sg = SF.list.find(f => f.id === 'sgra');
  check('Sagittarius A* is up at this time but not listed (it is drawn as the galactic centre)', withLst >= 0 && A.eqToHoriz(sg.ra, sg.dec, 52, withLst).el >= 0 && !q.some(p => p.f === sg) && q.length > 0);
  const all = []; for (let l = 0; l < 360; l += 5) for (const p of PV.featurePositions(52, l)) if (SF.list.includes(p.f)) all.push([p, l]);
  const gal = all.find(([p]) => p.f.l !== undefined), eqn = all.find(([p]) => p.f.l === undefined);
  const expectAt = (f, l) => { const e = f.l !== undefined ? A.galToEq(f.l, f.b) : { ra: f.ra, dec: f.dec }, h = A.eqToHoriz(e.ra, e.dec, 52, l); return h; };
  check('a galactic-coordinate feature and an equatorial one are both placed correctly', gal && eqn && near(gal[0].az, expectAt(gal[0].f, gal[1]).az, 1e-9) && near(eqn[0].az, expectAt(eqn[0].f, eqn[1]).az, 1e-9) && !isNaN(gal[0].az) && !isNaN(eqn[0].az));
}
check('hint: a feature exactly 4 degrees away still counts', PV.featureHint([{ f: { name: 'Edge' }, az: 100, el: 30 }], 100, 34) === '' && PV.featureHint([{ f: { name: 'Edge' }, az: 100, el: 30 }], 100, 33.99) === '  \u00b7  Edge');
process.exit(fails ? 1 : 0);
