// Wording and rules behind the obstruction page: js/obstructview.js and js/obstructio.js. Run: node test/obstructview-test.js
const V = require('../js/obstructview.js'), IO = require('../js/obstructio.js'), M = require('../js/model.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const hz = (bin = 30) => ({ bin, el: new Array(360 / bin).fill(0) });

// ---- chart-side wording ----
check('who: a site is named and escaped', /<b>A&amp;B<\/b> \(IO82\)/.test(V.whoHtml({ name: 'A&B' }, 'IO82')));
check('who: no site means the working profile', V.whoHtml(null, '').includes('working profile') && !V.whoHtml(null, '').includes('Switch'));
check('legend has one entry per obstruction type', (V.legendHtml().match(/<span>/g) || []).length === 3 && V.legendHtml().includes(V.TYCOL[2]));
let h = hz(10); h.el[0] = 5; h.el[1] = 5; h.el[2] = 5; h.ty = new Array(36).fill(0); h.ty[1] = 1; h.ty[2] = 2; h.dp = new Array(36).fill(0); h.dp[1] = 4; h.dp[5] = 9;
check('type summary counts degrees per type and own depths', V.typeSummary(h) === 'Obstructed directions: 10° solid, 10° deciduous foliage, 10° evergreen foliage. Anything not tagged counts as solid. 10° have their own foliage depth; the rest use the default.', V.typeSummary(h));
check('type summary without own depths omits that sentence', !V.typeSummary(hz()).includes('own foliage depth'));
check('untyped obstructions count as solid', V.typeSummary({ bin: 10, el: [3, 0, 3], dp: null }).startsWith('Obstructed directions: 20° solid, 0° deciduous'));
h.tq = new Array(36).fill(-1); h.tq[0] = 40; h.tq[1] = 80; h.tq[2] = 101; h.tq[7] = 50;   // bin 7 has no obstruction
const g = V.guesses(h);
check('guesses: only obstructed bins the suggester typed', JSON.stringify(g) === '[{"i":0,"q":40},{"i":1,"q":80}]', JSON.stringify(g));
check('guesses: no confidences means none', V.guesses({ bin: 10, el: [5] }).length === 0);
check('review text counts degrees and unsure guesses', V.reviewText(g, 10).startsWith('2 of the obstructed directions (20°) were typed by the suggester, not by you; 1 of them it was unsure about'));
check('review list is least sure first, with type and %', V.reviewListHtml(g, h) === '<button class="chip" data-i="0">0–10° · Building · 40%</button><button class="chip" data-i="1">10–20° · Deciduous · 80%</button>', V.reviewListHtml(g, h));
const many = Array.from({ length: 12 }, (_, i) => ({ i, q: 90 - i })), big = { bin: 10, el: new Array(36).fill(1) };
check('review list shows at most 8', (V.reviewListHtml(many, big).match(/<button/g) || []).length === 8 && V.reviewListHtml(many, big).includes('data-i="11"'));
check('tick colours: yours, unsure, confident', V.tickColor(101) === '#58d68d' && V.tickColor(59) === '#ffb020' && V.tickColor(60) === '#cbd5e1' && V.tickColor(100) === '#cbd5e1');

// ---- foliage form ----
const f1 = V.lossForm({}, M.DEF_LOSS, M.DEPTHS);
check('loss form: defaults select the default depth', f1.sel === M.DEPTHS.find(d => d.m === M.DEF_LOSS.depth).m && f1.tb.depth === M.DEF_LOSS.depth && f1.options.endsWith('<option value="custom">Custom depth…</option>'));
check('loss form: an odd depth selects custom', V.lossForm({ lossTable: { depth: 7.5 } }, M.DEF_LOSS, M.DEPTHS).sel === 'custom');
check('loss form: user table overrides defaults', V.lossForm({ lossTable: { evergreen: 9 } }, M.DEF_LOSS, M.DEPTHS).tb.evergreen === 9);
check('depth options start with the default entry', V.depthOptions(M.DEPTHS).startsWith('<option value="0">Default depth (setting below)</option>') && V.depthOptions(M.DEPTHS).includes('value="' + M.DEPTHS[0].m + '"'));
const ld = (d, f, s) => (s === 'bare' ? 1 : 2) * d + f / 1000;
check('loss now text', V.lossNowText({ freq: 432 }, ld) === 'At 432 MHz: bare 1.4 dB, in leaf 2.4 dB, evergreen 4.4 dB. Current budget: 3 dB (set on the planner).', V.lossNowText({ freq: 432 }, ld));
check('loss now text: default 144 MHz and set budget', V.lossNowText({ maxLoss: 5 }, ld).startsWith('At 144 MHz:') && V.lossNowText({ maxLoss: 5 }, ld).includes('budget: 5 dB') && V.lossNowText({ maxLoss: 0 }, ld).includes('budget: 0 dB'));
check('loss table from the form boxes', JSON.stringify(V.lossTableFrom({ depth: '4', bare: '0.5', leaf: 'x', ever: '-2' })) === '{"depth":4,"decid_bare":0.5,"decid_leaf":0,"evergreen":0}');

// ---- painting ----
check('brush half-width: a 10° brush on 5° bins covers one bin each side', V.brushHalf(10, 5) === 1 && V.brushHalf(5, 5) === 0 && V.brushHalf(20, 5) === 2 && V.brushHalf(0, 5) === 0);
let w = hz(10);
V.paintRun(w, 3, null, 1, { el: 20, type: 'keep', depth: 0 });
check('paint keep: elevation set on the bin and its neighbours, no types created', JSON.stringify(w.el.slice(0, 6)) === '[0,0,20,20,20,0]' && !w.ty && !w.dp);
w = hz(10); V.paintRun(w, 0, null, 1, { el: 15, type: '1', depth: 6 });
check('paint wraps round north and sets type and depth for foliage', w.el[35] === 15 && w.el[0] === 15 && w.el[1] === 15 && w.ty[35] === 1 && w.dp[0] === 6 && w.dp[10] === 0);
w = hz(10); V.paintRun(w, 2, null, 0, { el: 15, type: '0', depth: 6 });
check('paint solid sets type 0 but no depth', w.ty[2] === 0 && !w.dp);
V.paintRun(w, 2, null, 0, { el: 0.5, type: '2', depth: 6 });
check('painting under 1° clears elevation, type and depth', w.el[2] === 0 && w.ty[2] === 0);
w = hz(10); w.dp = new Array(36).fill(3); V.paintRun(w, 2, null, 0, { el: 0, type: 'keep', depth: 6 });
check('clearing resets an existing depth', w.dp[2] === 0 && w.dp[3] === 3);
w = hz(10); const rr = V.paintRun(w, 6, 3, 0, { el: 9, type: 'keep', depth: 0 });
check('dragging forwards paints every bin between', rr === 6 && [3, 4, 5, 6].every(i => w.el[i] === 9) && w.el[2] === 0 && w.el[7] === 0);
w = hz(10); V.paintRun(w, 3, 6, 0, { el: 9, type: 'keep', depth: 0 });
check('dragging backwards paints every bin between', [3, 4, 5, 6].every(i => w.el[i] === 9) && w.el[2] === 0 && w.el[7] === 0);
w = hz(10); V.paintRun(w, 4, 4, 0, { el: 9, type: 'keep', depth: 0 });
check('a drag within one bin paints just that bin', w.el.filter(e => e === 9).length === 1);
w = hz(10); w.ty = new Array(36).fill(1); V.paintRun(w, 4, null, 0, { el: 9, type: 'keep', depth: 0 });
check('painting with keep leaves the existing types', w.ty.every(t => t === 1));
w = hz(10); w.ty = new Array(36).fill(0); V.paintCell(w, 0, { el: 9, type: '1', depth: 5 }); V.paintCell(w, 1, { el: 9, type: '2', depth: 7 });
check('depth set for evergreen too', w.dp[0] === 5 && w.dp[1] === 7 && w.dp.length === 36);

// ---- saved profiles ----
check('profile hint: no backend, not signed in, fine', IO.profileHint(false, false).startsWith('No backend') && IO.profileHint(true, false).startsWith('Not signed in') && IO.profileHint(true, true) === '');
check('profile hint: no backend wins over sign-in', IO.profileHint(false, true).startsWith('No backend'));
check('profile table: empty', IO.profileTable([], String).includes('Nothing saved yet.') && !IO.profileTable([], String).includes('<thead>'));
const row = IO.profileTable([{ id: 'ab1', createdAt: 'T', label: '<b>x', source: 'scan', maxEl: 22.6 }, { id: 'c', createdAt: 'U', label: 'y', source: 'weird<', maxEl: 0 }], t => '@' + t);
check('profile table: escaped labels, source names, tallest, buttons', row.includes('<td>@T</td><td>&lt;b&gt;x</td><td>📱 live scan</td><td>23°</td>') && row.includes('data-load="ab1"') && row.includes('data-del="ab1"') &&
  row.includes('weird&lt;') && row.includes('<th>Saved</th>'), row);
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All obstruction-page logic tests passed');
