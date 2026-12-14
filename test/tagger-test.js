// Obstruction-type suggester + loss model tests. Run: node test/tagger-test.js
// IMPORTANT: the images here are SYNTHETIC. Passing proves the code behaves as designed, not that it is accurate on real photos.
const T = require('../js/tagger.js'), P = require('../js/photo.js'), M = require('../js/model.js'), Sc = require('../js/scanner.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };

let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.2;
const W = 360, H = 203;

// Skyline height per column for one kind of obstruction (the random draws happen in the same order as before).
function skylineTop(kind, base) {
  const top = new Array(W), shape = SHAPES[kind] || SHAPES.other;
  if (kind === 'building') {
    const slope = rnd() < 0.5 ? 0 : (rnd() - 0.5) * 0.3, gable = rnd() < 0.5, peak = 60 + Math.floor(rnd() * 120);
    for (let x = 0; x < W; x++) top[x] = Math.round(base + (gable ? -Math.abs(x - peak) * 0.25 : slope * x));
  } else for (let x = 0; x < W; x++) top[x] = Math.round(shape(base, x));
  return top;
}
const SHAPES = {
  evergreen: (base, x) => base + 9 * ((x % 9) / 9 - 0.5) * 2 + gauss() * 2 + 10 * Math.sin(x / 31),
  decid: (base, x) => base + 7 * Math.sin(x / 7) + gauss() * 4 + 12 * Math.sin(x / 40),
  other: (base, x) => base + (rnd() < 0.5 ? 0 : 8 + rnd() * 16) + 10 * Math.sin(x / 25)
};
// Paints one pixel below the skyline for each kind of obstruction.
function paintBelow(kind, px, x, y, col) {
  if (kind === 'building') { const wnd = ((x >> 4) + (y >> 4)) % 5 === 0 && rnd() < 0.5; const k = wnd ? 0.75 : 1; px.set(x, y, col.hue[0] * k + gauss() * 3, col.hue[1] * k + gauss() * 3, col.hue[2] * k + gauss() * 3); }
  else if (kind === 'evergreen') { px.set(x, y, col.evg[0] + gauss() * 8, col.evg[1] + gauss() * 10, col.evg[2] + gauss() * 8); if (rnd() < 0.015) px.sky(x, y); }
  else if (kind === 'decid') { if (rnd() < 0.08) px.sky(x, y); else px.set(x, y, col.leaf[0] + gauss() * 14, col.leaf[1] + gauss() * 16, col.leaf[2] + gauss() * 10); }
  else { const branch = ((x * 7 + y * 3) % 11 < 3) || rnd() < 0.12; if (branch) px.set(x, y, 62 + gauss() * 8, 54 + gauss() * 8, 48 + gauss() * 8); else px.sky(x, y); }
}
function frame(kind) {
  const d = new Uint8ClampedArray(W * H * 4), base = 70 + Math.floor(rnd() * 40);
  const set = (x, y, r, g, b) => { const i = (y * W + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; };
  const px = { set, sky: (x, y) => set(x, y, 128 + gauss() * 3, 175 + gauss() * 3, 235 + gauss() * 3) };
  const top = skylineTop(kind, base);
  const brick = rnd() < 0.5, hue = brick ? [165, 100, 85] : [92, 92, 98], evg = [24 + rnd() * 20, 55 + rnd() * 25, 28 + rnd() * 20], leaf = [60 + rnd() * 30, 120 + rnd() * 30, 40 + rnd() * 20];
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) {
    if (y < top[x]) px.sky(x, y); else paintBelow(kind, px, x, y, { hue, evg, leaf });
  }
  return d;
}
const KINDS = ['building', 'decid', 'evergreen'];

function columnPreds(kind, model) {
  const data = frame(kind), ys = P.median3(P.skylineRows(data, W, H, 120)), cf = T.columnFeatures(data, W, H, ys, 120);
  const out = [], feats = [];
  for (let x = 0; x < W; x++) { if (cf[x * T.NF + 7] <= 0) continue; const f = Array.from(cf.subarray(x * T.NF, x * T.NF + T.NF)); feats.push(f); out.push(model.predict(f).best); }
  // bin-level: average features over groups of 20 columns (like a 5-degree bin)
  const bins = []; for (let i = 0; i + 20 <= feats.length; i += 20) { const m = new Array(T.NF).fill(0); for (let k = 0; k < 20; k++) for (let j = 0; j < T.NF; j++) m[j] += feats[i + k][j] / 20; bins.push(m); }
  return { cols: out, bins, feats };
}

// ---- 1. priors on synthetic archetypes (bare deciduous synthetic is treated as 'decid': the same class) ----
{
  const model = new T.TagModel(), conf = KINDS.map(() => [0, 0, 0]);
  const wantOf = { building: 0, decid: 1, evergreen: 2, bare: 1 };
  const kinds = ['building', 'decid', 'evergreen', 'bare'], per = {};
  for (const k of kinds) { per[k] = [0, 0]; for (let r = 0; r < 20; r++) { const { bins } = columnPreds(k, model); for (const b of bins) { const p = model.predict(b); per[k][1]++; if (p.best === wantOf[k]) per[k][0]++; if (k !== 'bare') conf[wantOf[k]][p.best]++; } } }
  for (const k of kinds) console.log('   prior accuracy on synthetic ' + k + ': ' + (100 * per[k][0] / per[k][1]).toFixed(0) + '% of ' + per[k][1] + ' bins');
  for (const k of kinds) check('priors: synthetic ' + k + ' mostly classed as ' + T.NAMES[wantOf[k]], per[k][0] / per[k][1] >= 0.75);
}

// ---- 2. learning: a camera/obstruction the priors get wrong is learned from a few tags ----
{
  const model = new T.TagModel();
  // user's "evergreen" is a pale blue-grey conifer the priors have never seen: make it by recolouring
  const odd = () => { const { feats } = columnPreds('evergreen', new T.TagModel()); return feats.map(f => { const g = f.slice(); g[0] = 0.05; g[1] = 0.35; g[2] = 0.15; g[3] = 0.02; g[4] = 0.0; return g; }); };
  const probe = odd(), before = probe.filter(f => model.predict(f).best === 2).length / probe.length;
  const trainSet = odd(); for (let e = 0; e < 4; e++) for (const f of trainSet) model.learn(f, 2, 0.1);
  const after = odd().filter(f => model.predict(f).best === 2).length / probe.length;
  check('learning: unusual evergreen improves with tags', after > before + 0.3 && after > 0.7, (before * 100).toFixed(0) + '% -> ' + (after * 100).toFixed(0) + '%');
  // and the learned model still recognises ordinary synthetic buildings
  let ok = 0, tot = 0; for (let r = 0; r < 10; r++) for (const b of columnPreds('building', model).bins) { tot++; if (model.predict(b).best === 0) ok++; }
  check('learning: does not forget buildings', ok / tot >= 0.7, (100 * ok / tot).toFixed(0) + '%');
  // persistence round-trip + junk rejected
  const copy = new T.TagModel(JSON.parse(JSON.stringify(model.toJSON())));
  check('model JSON round-trips', JSON.stringify(copy.w) === JSON.stringify(model.toJSON().w));
  const junk = new T.TagModel({ w: [[1, 2], [3]], n: 5 }); check('junk model falls back to priors', JSON.stringify(junk.w) === JSON.stringify(T.PRIOR));
  const nan = new T.TagModel({ w: [[NaN, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]] }); check('NaN weights rejected', JSON.stringify(nan.w) === JSON.stringify(T.PRIOR));
  // a handful of wrong tags cannot wreck the priors (pull-to-prior + clamp)
  const m2 = new T.TagModel(); for (let i = 0; i < 40; i++) m2.learn([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1], 1, 0.15);
  check('weights stay bounded', m2.w.every(r => r.every(v => Math.abs(v) <= 20)));
}

// ---- 3. conservative decision rule ----
{
  check('low-confidence foliage becomes solid', T.decide({ best: 1, conf: 0.55 }) === 0);
  check('confident foliage stays foliage', T.decide({ best: 2, conf: 0.8 }) === 2);
  check('solid needs only 50%', T.decide({ best: 0, conf: 0.52 }) === 0);
}

// ---- 4. scanner integration: tag wins over suggestion, unseen bins keep existing types ----
{
  const sc = new Sc.SkylineScanner(5), model = new T.TagModel();
  for (let i = 0; i < 12; i++) { sc.cells[i].vals = [10, 10, 10, 10]; sc.cells[i].fn = 10; sc.cells[i].fs = Float32Array.from([0.1, 0.9, 0.05, 0, 0, 0.2, 0, 1].map(v => v * 10)); }
  sc.cells[0].tag = 0;
  const auto = sc.typeFor(1, model); check('untagged bin gets an automatic suggestion', auto && auto.source === 'auto');
  const t = sc.typeFor(0, model); check('manual tag wins', t.source === 'tag' && t.ty === 0 && t.conf === 1);
  const existing = new Array(72).fill(0); existing[40] = 2;
  const ty = sc.toTypes(model, true, existing); check('unseen bins keep their existing type', ty[40] === 2 && ty.length === 72);
  const noAuto = sc.toTypes(model, false, null); check('auto off: untagged bins are solid', noAuto.every((v, i) => i === 0 ? v === 0 : v === 0));
  sc.cells[2].tag = 1; check('manual foliage tag saved even with auto off', sc.toTypes(model, false, null)[2] === 1);
}

// ---- 5. loss model and analysis ----
{
  check('solid blocks completely', M.lossDb(0, 144, 'leaf') === Infinity);
  check('leaf > bare at 144 MHz', M.lossDb(1, 144, 'leaf') > M.lossDb(1, 144, 'bare'));
  { const w = M.woodland(466.475); check('ITU table row reproduced', Math.abs(w.gamma - 0.12) < 1e-9 && Math.abs(w.am - 18.0) < 1e-9);
    check('1 m path loses about gamma dB', Math.abs(M.lossDb(1, 466.475, 'leaf', { depth: 1, decid_leaf: 1 }) - 0.12) < 0.005);
    check('loss saturates at the cap', M.lossDb(1, 466.475, 'leaf', { depth: 5000, decid_leaf: 1 }) <= 18.0 + 1e-9); }
  check('loss grows with frequency', M.lossDb(1, 1296, 'leaf') > M.lossDb(1, 144, 'leaf'));
  check('custom depth respected', M.lossDb(1, 432, 'leaf', { depth: 20 }) > 1.5 * M.lossDb(1, 432, 'leaf', { depth: 10 }));
  const jan = Date.UTC(2026, 0, 15), jul = Date.UTC(2026, 6, 15);
  check('auto season north: Jan bare, Jul leaf', M.seasonAt(jan, 52, 'auto') === 'bare' && M.seasonAt(jul, 52, 'auto') === 'leaf');
  check('auto season south is flipped', M.seasonAt(jan, -33, 'auto') === 'leaf' && M.seasonAt(jul, -33, 'auto') === 'bare');
  check('explicit season overrides', M.seasonAt(jan, 52, 'leaf') === 'leaf');
  check('auto season in the tropics ignores the date', ['seasonAt'].every(() => [jan, jul].every(t => [0, 10, -10, 23.43, -23.43, 0.1, -0.1].every(l => M.seasonAt(t, l, 'auto') === 'leaf'))));
  check('auto season just outside the tropics follows the date', M.seasonAt(jan, 23.45, 'auto') === 'bare' && M.seasonAt(jul, 23.45, 'auto') === 'leaf' && M.seasonAt(jan, -23.45, 'auto') === 'leaf' && M.seasonAt(jul, -23.45, 'auto') === 'bare');
  check('tropics edge is the Tropic of Cancer', M.TROPICS_DEG === 23.44 && M.seasonAt(jan, 23.44, 'auto') === 'bare' && M.seasonAt(jan, -23.44, 'auto') === 'leaf' && M.seasonAt(jul, -23.44, 'auto') === 'bare');
  check('explicit bare still wins in the tropics', M.seasonAt(jan, 0, 'bare') === 'bare');
  const near = (a, b) => Math.abs(a - b) < 1e-9, W = M.leafWindow, S = M.SEASON;
  check('leaf window at the reference latitude is the anchor dates', W(52).start === 115 && W(52).end === 288 && W(-52).start === 115 && S.refLat === 52);
  check('leaf window: later start and earlier end per degree north (Richardson et al. 2019 slopes)', S.startPerDeg === 2.65 && S.endPerDeg === 2.01 && near(W(57.5).start, 115 + 2.65 * 5.5) && near(W(57.5).end, 288 - 2.01 * 5.5) && near(W(40).start, 115 - 2.65 * 12) && near(W(40).end, 288 + 2.01 * 12));
  check('leaf window is clamped to 30..60.6 degrees', S.minLat === 30 && S.maxLat === 60.6 && near(W(70).start, W(60.6).start) && near(W(89).end, W(60.6).end) && near(W(25).start, W(30).start) && near(W(-25).end, W(30).end) && near(W(-70).start, W(60.6).start) && !near(W(60.6).start, W(60).start) && !near(W(30).start, W(31).start));
  const at = (m, d) => Date.UTC(2026, m, d, 12);
  check('Scotland leafs out later than London, Florida earlier', M.seasonAt(at(2, 1), 57.5, 'auto') === 'bare' && M.seasonAt(at(2, 1), 28.5, 'auto') === 'leaf' && M.seasonAt(at(4, 1), 57.5, 'auto') === 'bare' && M.seasonAt(at(4, 1), 52, 'auto') === 'leaf');
  check('Scotland drops leaves before London, Florida after', M.seasonAt(at(9, 10), 57.5, 'auto') === 'bare' && M.seasonAt(at(9, 10), 52, 'auto') === 'leaf' && M.seasonAt(at(10, 20), 28.5, 'auto') === 'leaf' && M.seasonAt(at(11, 1), 28.5, 'auto') === 'bare');
  check('southern hemisphere is the north window half a year later, with the same latitude shift', M.seasonAt(at(8, 1), -57.5, 'auto') === 'bare' && M.seasonAt(at(0, 15), -28.5, 'auto') === 'leaf'
    && M.seasonAt(at(5, 1), -28.5, 'auto') === 'bare' && M.seasonAt(at(2, 1), -57.5, 'auto') === 'leaf' && M.seasonAt(at(6, 15), -28.5, 'auto') === 'bare' && M.seasonAt(at(2, 1), -28.5, 'auto') === 'leaf');

  // Same obstruction, three types: usable hours must order solid <= evergreen <= bare, and a missing ty equals all-solid.
  const run = (ty, maxLoss, season) => {
    const hz = M.makeHorizon(5, 25); if (ty !== undefined) hz.ty = new Array(72).fill(ty);
    const S = M.analyze({ start: Date.UTC(2026, 0, 10), days: 30, stepMin: 10, me: { lat: 52, lon: -2, horizon: hz, margin: 1, minEl: 0, maxLoss, season, lossTable: { depth: 10 } }, dx: null, freq: 144, sunKeep: 15 });
    return { usable: S.filter(s => s.state === 3).length, withLoss: S.filter(s => s.state === 3 && s.loss > 0).length, S };
  };
  // at 144 MHz and 10 m of foliage the table gives bare 0.44 dB, in leaf 0.54 dB; a 0.5 dB budget separates them
  const none = run(undefined, 0.5, 'bare'), solid = run(0, 0.5, 'bare'), bare = run(1, 0.5, 'bare'), leaf = run(1, 0.5, 'leaf'), ever = run(2, 0.5, 'bare'), ever10 = run(2, 3, 'bare'), noBudget = run(1, 0, 'bare');
  check('untyped horizon behaves as solid', none.usable === solid.usable && none.withLoss === 0);
  check('bare deciduous opens up extra time at 0.5 dB', bare.usable > solid.usable && bare.withLoss > 0, solid.usable + ' -> ' + bare.usable);
  check('leaf deciduous (0.54 dB) stays blocked at 0.5 dB', leaf.usable === solid.usable);
  check('evergreen blocked at 0.5 dB, allowed at 3 dB', ever.usable === solid.usable && ever10.usable > solid.usable);
  check('zero loss budget = classic behaviour', noBudget.usable === solid.usable);
  check('samples report their loss', bare.S.some(s => s.loss > 0.4 && s.loss < 0.5));
  const W2 = M.windows(bare.S, 10, s => s.state === 3, 144, { lat: 52, lon: -2 }); check('windows report max loss', W2.some(w => w.maxLoss > 0) && W2.every(w => typeof w.maxLoss === 'number'));
  // per-direction depth: a thin hedge passes more than a dense belt, same direction otherwise identical
  check('depth override changes loss', M.lossDb(1, 432, 'leaf', { depth: 10 }, 2) < M.lossDb(1, 432, 'leaf', { depth: 10 }, 15) && M.lossDb(1, 432, 'leaf', { depth: 10 }, 0) === M.lossDb(1, 432, 'leaf', { depth: 10 }));
  { const hz = M.makeHorizon(5, 25); hz.ty = new Array(72).fill(1); hz.dp = new Array(72).fill(0); for (let i = 0; i < 36; i++) hz.dp[i] = 2; for (let i = 36; i < 72; i++) hz.dp[i] = 30;
    const S = M.analyze({ start: Date.UTC(2026, 6, 10), days: 30, stepMin: 10, me: { lat: 52, lon: -2, horizon: hz, margin: 1, minEl: 0, maxLoss: 1, season: 'leaf', lossTable: {} }, dx: null, freq: 432, sunKeep: 15 });
    const thin = S.filter(s => s.state === 3 && s.loss > 0 && s.az < 180).length, dense = S.filter(s => s.state === 3 && s.loss > 0 && s.az >= 180).length;
    check('thin side passes at a 1 dB budget, dense side does not', thin > 0 && dense === 0, thin + ' vs ' + dense);
    const r = M.resampleHorizon(hz, 10), c = M.cloneHorizon(hz); check('resample/clone keep depth', r.dp && r.dp[0] === 2 && r.dp[35] === 30 && c.dp[40] === 30 && c.dp !== hz.dp);
    const q = M.makeHorizon(5, 0); M.paintBlock(q, 10, 20, 20, { force: true, ty: 2, dp: 8 }); check('paintBlock sets depth', q.dp.filter(v => v === 8).length === 2); }
  // resample and clone keep types
  const h = M.makeHorizon(5, 0); h.ty = new Array(72).fill(0); h.ty[11] = 2; const r = M.resampleHorizon(h, 10), c = M.cloneHorizon(h);
  check('resample keeps types', r.ty && r.ty.length === 36 && r.ty[5] === 2 && r.ty[0] === 0);
  c.ty[11] = 0; check("clone is independent", h.ty[11] === 2);
  M.paintBlock(h, 100, 120, 20, { force: false, ty: 1 }); check('paintBlock sets type', h.ty[Math.floor(110 / 5)] === 1);
  const refused = o => { try { M.paintBlock(M.makeHorizon(5, 0), 0, 10, 5, o); return false; } catch (e) { return e instanceof TypeError; } };
  check('paintBlock refuses options that are not an object, and accepts none', refused(5) && refused('force') && !refused(undefined) && !refused(null) && !refused({}));
}

// ---- foliage table against the saved text of ITU-R P.833-10 (extracted from the PDF with pdftotext, 2026-12-12) ----
{ const fs = require('fs'), path = require('path'), txt = fs.readFileSync(path.join(__dirname, 'data', 'itu-r-p833-10-extracted.txt'), 'utf8');
  const g = txt.match(/0\.04\s+0\.12\s+0\.17\s+0\.30\s+0\.34/), am = txt.match(/9\.4\s+18\.0\s+26\.5\s+29\.0\s+34\.1/);
  check('ITU P.833-10 text contains our gamma row 0.04 0.12 0.17 0.30 0.34', !!g && M.ITU_WOODLAND.map(r => r[1]).join(' ') === '0.04 0.12 0.17 0.3 0.34');
  check('ITU P.833-10 text contains our Am row 9.4 18.0 26.5 29.0 34.1', !!am && M.ITU_WOODLAND.map(r => r[2]).join(' ') === '9.4 18 26.5 29 34.1');
  check('table frequencies 105.9 466.475 949.0 1852.2 2117.5 appear in the text', ['105.9', '466.475', '949.0', '1852.2', '2117.5'].every(f => txt.includes(f)) && M.ITU_WOODLAND.map(r => r[0]).join(' ') === '105.9 466.475 949 1852.2 2117.5');
  check('text says in-leaf is about 20% greater near 1 GHz; our multipliers are in that ratio', /about\s+20% greater/.test(txt.replace(/\s+/g, ' ')) && Math.abs(M.DEF_LOSS.decid_leaf / M.DEF_LOSS.decid_bare - 1.2) < 0.05);
  check('text says equation (1) does not apply to a single vegetative obstruction', /does not apply for a radio path obstructed by a single vegetative/.test(txt.replace(/\s+/g, ' ')));
  // other published models, hand calculations
  check('ITU slant eq (4) at 432 MHz, 4 m, 30 deg = 4.47 dB', Math.abs(M.ituSlant(432, 4, 30) - 4.47) < 0.02, M.ituSlant(432, 4, 30).toFixed(3));
  check('Weissberger at 432 MHz, 4 m = 0.45 * 0.432^0.284 * 4 = 1.42 dB; above 14 m uses the second branch', Math.abs(M.weissberger(432, 4) - 1.42) < 0.01 && Math.abs(M.weissberger(432, 20) - 1.33 * Math.pow(0.432, 0.284) * Math.pow(20, 0.588)) < 1e-9);
  check('our Am agrees with the Mulhouse and St Petersburg fits within 25% from 432 to 3400 MHz', [432, 949, 1296, 2320, 3400].every(f => M.AM_FITS.slice(1).every(x => Math.abs(M.woodland(f).am / (x.a1 * Math.pow(f, x.alpha)) - 1) < 0.25)));
  check('for 4 m at 432 MHz equation (1) is within 2% of the straight line gamma*d', (() => { const w = M.woodland(432), a = w.am * (1 - Math.exp(-4 * w.gamma / w.am)); return Math.abs(a / (4 * w.gamma) - 1) < 0.02; })()); }
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All tagger/loss tests passed');
