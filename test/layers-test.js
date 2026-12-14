// Layered obstructions: a solid base (wall, building, hill) under foliage. js/horizon.js, js/model.js, js/obstructview.js, js/obstructio.js.
// Run: node test/layers-test.js
const H = require('../js/horizon.js'), M = require('../js/model.js'), V = require('../js/obstructview.js'), IO = require('../js/obstructio.js'), F = require('../js/foliage.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const flat = (bin = 10) => H.makeHorizon(bin, 0);

// ---- horizon: storing and reading the base ----
let h = flat();
check('no base by default', H.baseAt(h, 5) === 0);
H.paintBlock(h, 0, 40, 30, { ty: 1, dp: 4, base: 12 });
check('block with a base: top, type and base set', h.el[0] === 30 && h.ty[0] === 1 && h.sb[0] === 12 && h.sb[5] === 0 && H.baseAt(h, 5) === 12 && H.baseAt(h, 45) === 0);
check('base is read per direction (second bin of the block)', H.baseAt(h, 15) === 12 && H.baseAt(h, 35) === 12);
check('base is read by azimuth with wrap-around', H.baseAt(h, 365) === 12 && H.baseAt(h, -355) === 12);
H.paintBlock(h, 0, 10, 20, { force: true, ty: 1 });
check('lowering the top pulls the base down with it', h.el[0] === 20 && h.sb[0] === 12 && h.sb[1] === 12);
H.paintBlock(h, 0, 10, 8, { force: true });
check('a base never rises above the top', h.sb[0] === 8 && H.baseAt(h, 5) === 8);
h.sb[0] = 99; check('baseAt is capped by the top of the obstruction', H.baseAt(h, 5) === h.el[0]);
check('block without a base leaves bases alone', (() => { const g = flat(); H.paintBlock(g, 0, 20, 10, {}); return !g.sb; })());
let c = H.cloneHorizon(h); c.sb[3] = 1;
check('clone copies the base array', h.sb[3] !== 1 && c.sb.length === h.sb.length);
check('clone without a base has none', !('sb' in H.cloneHorizon(flat())));
let g = flat(10); g.el[0] = 40; g.sb = new Array(36).fill(0); g.sb[0] = 15; g.sb[1] = 15;
let r = H.resampleHorizon(g, 5);
check('resample keeps the base per direction', r.sb.length === 72 && r.sb[0] === 15 && r.sb[1] === 15 && r.sb[2] === 0, JSON.stringify(r.sb.slice(0, 4)));
g.sb[10] = 20; g.el[10] = 30; g.sb[11] = 6; g.el[11] = 30; r = H.resampleHorizon(g, 5);
check('resample: the base follows its direction', r.sb[20] === 20 && r.sb[21] === 20 && r.sb[22] === 6 && r.sb[23] === 6 && r.sb[19] === 0, JSON.stringify(r.sb.slice(18, 25)));
check('resample: base is never above the top', r.sb.every((b, i) => b <= r.el[i]));
check('resample: no base stays none', !('sb' in H.resampleHorizon(flat(), 5)));

// ---- model: the loss rule ----
const me = { lat: 51.5, horizon: h, margin: 2, minEl: 0, season: 'leaf', maxLoss: 100, lossTable: undefined };
const cl = (el, base) => M.classify({ el, az: 145, sep: 40, hz: 30, ty: 1, base, ceiling: 32, t: Date.UTC(2026, 5, 1) }, me, 432, 5);
check('moon in the foliage above a base is passable', cl(20, 10).state === 3 && cl(20, 10).loss > 0);
check('moon below the base is blocked, however much loss is allowed', cl(9, 10).state === 1 && cl(11.9, 10).state === 1);
check('the base blocks up to its top plus the margin, and passes from there', cl(11.99, 10).state === 1 && cl(12, 10).state === 3);
check('no base: foliage all the way down', cl(1, 0).state === 3 && cl(1, undefined).state === 3);
check('foliage loss above a base equals the plain foliage loss', cl(20, 10).loss === F.lossDb(1, 432, 'leaf', undefined, 0));
check('above the whole obstruction: clear', cl(33, 10).state === 3 && cl(33, 10).loss === 0);

// ---- painting on the chart ----
let w = flat(); V.paintRun(w, 2, null, 0, { el: 40, type: '1', depth: 4, layer: 'top' });
V.paintRun(w, 2, null, 1, { el: 15, type: 'keep', depth: 0, layer: 'base' });
check('painting the base sets it and leaves the top and type', w.sb[2] === 15 && w.sb[1] === 15 && w.sb[3] === 15 && w.el[2] === 40 && w.ty[2] === 1 && w.sb[0] === 0);
check('painting the base above the top raises the top', w.el[1] === 15 && w.el[3] === 15);
V.paintRun(w, 2, null, 0, { el: 0, type: 'keep', depth: 0, layer: 'base' });
check('painting a base under 1° removes it', w.sb[2] === 0 && w.el[2] === 40);
w.sb[2] = 5; V.paintRun(w, 2, null, 0, { el: 40, type: 'keep', depth: 0, layer: 'top' });
check('painting the top higher leaves a lower base alone', w.sb[2] === 5 && w.el[2] === 40);
V.paintRun(w, 2, null, 0, { el: 10, type: 'keep', depth: 0, layer: 'top' });
w.sb[2] = 25; V.paintRun(w, 2, null, 0, { el: 10, type: 'keep', depth: 0, layer: 'top' });
check('painting the top lower than the base pulls the base down', w.sb[2] === 10);
w = flat(); V.paintRun(w, 4, null, 0, { el: 1, type: 'keep', depth: 0, layer: 'base' });
check('a base of exactly 1° is kept, under 1° is cleared', w.sb[4] === 1 && (V.paintRun(w, 4, null, 0, { el: 0.9, type: 'keep', depth: 0, layer: 'base' }), w.sb[4] === 0));
w = flat(); w.el[3] = 20; V.paintRun(w, 3, null, 0, { el: 20, type: 'keep', depth: 0, layer: 'base' });
check('a base equal to the top is allowed', w.sb[3] === 20 && w.el[3] === 20);
check('painting a top does not create a base array', (() => { const q = flat(); V.paintRun(q, 1, null, 0, { el: 5, type: 'keep', depth: 0 }); return !q.sb; })());

// ---- wording ----
check('readout without a base', V.readoutText(90.4, 25, 0) === 'az 90°  ·  obstruction there 25°');
check('readout with a base', V.readoutText(90, 25, 12) === 'az 90°  ·  obstruction there 25° (solid up to 12°)');
h = flat(); h.el[0] = 20; h.el[1] = 20; h.sb = new Array(36).fill(0); h.sb[0] = 5;
check('summary mentions the base degrees', V.typeSummary(h).endsWith(' 10° have a solid base under the obstruction (solid up to the dashed line, the type above it).'));
h.sb[0] = 0; check('summary is silent with no base', !V.typeSummary(h).includes('solid base'));

// ---- export and import ----
const sb = new Array(36).fill(0); sb[0] = 7; const el = new Array(36).fill(0); el[0] = 20;
const txt = IO.exportJson({ lat: 1, lon: 2, horizon: { bin: 10, el, sb } });
check('export carries the base', JSON.parse(txt).sb[0] === 7);
const back = IO.parseImport(txt, 10, H.horizonFromPoints);
check('import restores the base', back.sb && back.sb[0] === 7 && back.sb.length === 36);
const bad = JSON.stringify({ bin: 10, el, sb: sb.slice(1) });
check('import ignores a base of the wrong length', !('sb' in IO.parseImport(bad, 10, H.horizonFromPoints)));
check('import ignores a base with impossible values', !('sb' in IO.parseImport(JSON.stringify({ bin: 10, el, sb: sb.map(() => 95) }), 10, H.horizonFromPoints)));
const high = sb.slice(); high[0] = 50;
check('import caps the base at the top', IO.parseImport(JSON.stringify({ bin: 10, el, sb: high }), 10, H.horizonFromPoints).sb[0] === 20);
const ok = sb.map(() => 0); ok[0] = 90; ok[1] = 0;
check('import accepts bases of exactly 0° and 90°', IO.parseImport(JSON.stringify({ bin: 10, el: el.map(() => 90), sb: ok }), 10, H.horizonFromPoints).sb[0] === 90);
for (const [n, v] of [['one too high', 95], ['negative', -1], ['not a number', 'x']]) { const q = sb.slice(); q[5] = v; check('import ignores a base with a value ' + n, !('sb' in IO.parseImport(JSON.stringify({ bin: 10, el, sb: q }), 10, H.horizonFromPoints))); }
// ---- the type keys ----
const keys = (sel, base) => V.keysHtml(sel, base), count = (h, re) => (h.match(re) || []).length;
check('keys: four buttons, one per choice, each with a tooltip', count(keys('keep', false), /<button /g) === 4 && count(keys('keep', false), / title="/g) === 4 && keys('keep', false).includes('Height only') && keys('keep', false).includes('Evergreen foliage'));
check('keys: the chosen one is on and pressed, the others are not', count(keys('1', false), /class="tykey on"/g) === 1 && keys('1', false).includes('class="tykey on" data-type="1" aria-pressed="true"') && keys('1', false).includes('data-type="2" aria-pressed="false"'));
check('keys: enabled when painting the obstruction', !keys('2', false).includes('disabled'));
check('keys: with the base all greyed out, solid shown, and the reason as the tooltip', count(keys('2', true), /disabled/g) === 4 && keys('2', true).includes('class="tykey on" data-type="0" aria-pressed="true"') && keys('2', true).split(V.BASE_WHY).length === 5);
check('keys: each type shows its colour', V.TYCOL.every(c => keys('keep', false).includes('background:' + c)));
check('keys: exact markup with deciduous chosen', V.keysHtml('1', false) === "<button type=\"button\" class=\"tykey\" data-type=\"keep\" aria-pressed=\"false\" title=\"Painting changes only the height and leaves each direction's type as it is.\">Height only</button><button type=\"button\" class=\"tykey\" data-type=\"0\" aria-pressed=\"false\" title=\"Painting also marks the obstruction as building / solid.\"><i style=\"background:#7a5b4f\"></i>Building / solid</button><button type=\"button\" class=\"tykey on\" data-type=\"1\" aria-pressed=\"true\" title=\"Painting also marks the obstruction as deciduous foliage.\"><i style=\"background:#6fae4a\"></i>Deciduous foliage</button><button type=\"button\" class=\"tykey\" data-type=\"2\" aria-pressed=\"false\" title=\"Painting also marks the obstruction as evergreen foliage.\"><i style=\"background:#1f7a4a\"></i>Evergreen foliage</button>");
check('keys: exact markup with the base', V.keysHtml('keep', true) === "<button type=\"button\" class=\"tykey\" data-type=\"keep\" aria-pressed=\"false\" disabled title=\"A solid base is always solid (a wall, building or hill), so there is no type to choose.\">Height only</button><button type=\"button\" class=\"tykey on\" data-type=\"0\" aria-pressed=\"true\" disabled title=\"A solid base is always solid (a wall, building or hill), so there is no type to choose.\"><i style=\"background:#7a5b4f\"></i>Building / solid</button><button type=\"button\" class=\"tykey\" data-type=\"1\" aria-pressed=\"false\" disabled title=\"A solid base is always solid (a wall, building or hill), so there is no type to choose.\"><i style=\"background:#6fae4a\"></i>Deciduous foliage</button><button type=\"button\" class=\"tykey\" data-type=\"2\" aria-pressed=\"false\" disabled title=\"A solid base is always solid (a wall, building or hill), so there is no type to choose.\"><i style=\"background:#1f7a4a\"></i>Evergreen foliage</button>");
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All layer tests passed');
