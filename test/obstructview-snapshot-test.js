// Exact wording and painting results of js/obstructview.js, compared with stored snapshots (see test/snap.js). Run: node test/obstructview-snapshot-test.js
const OV = require('../js/obstructview.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const O = (...o) => Object.assign({}, ...o), clone = x => JSON.parse(JSON.stringify(x));
const hz = (n, set) => { const h = { bin: 360 / n, el: new Array(n).fill(0) }; for (const [i, e, ty, dp, tq] of set) { h.el[i] = e; if (ty !== undefined) { h.ty = h.ty || new Array(n).fill(0); h.ty[i] = ty; } if (dp !== undefined) { h.dp = h.dp || new Array(n).fill(0); h.dp[i] = dp; } if (tq !== undefined) { h.tq = h.tq || new Array(n).fill(-1); h.tq[i] = tq; } } return h; };

snap('constants and who', [OV.TYCOL, OV.TYNAME, OV.legendHtml(), OV.whoHtml(null, ''), OV.whoHtml({ name: 'Back <garden>' }, 'IO91wm&'), OV.whoHtml({ name: "O'Neil" }, '"x"')]);
const h1 = hz(72, [[0, 10, 0], [1, 10, 1, 4], [2, 10, 2, 6], [3, 0.5, 1, 3], [4, 12], [5, 0, 2, 5], [6, 5, 1, 0]]);
snap('type summary', [OV.typeSummary(h1), OV.typeSummary(hz(72, [])), OV.typeSummary(hz(36, [[0, 5], [1, 5, 2]])), OV.typeSummary({ bin: 5, el: [3, 0, 4], ty: [0, 1, 2] }), OV.typeSummary({ bin: 5, el: [3, 0, 4], dp: [2, 9, 0] }), OV.typeSummary({ bin: 10, el: [1, 1, 1], dp: [1, 1, 1] }), OV.typeSummary(hz(72, [[7, 5, 2, 1]]))]);
const tqh = hz(72, [[0, 10, 0, undefined, 0], [1, 10, 1, undefined, 59], [2, 10, 2, undefined, 60], [3, 10, 0, undefined, 100], [4, 10, 1, undefined, 101], [5, 0, 1, undefined, 50], [6, 10, 2, undefined, -1], [7, 10, 1, undefined, 30], [8, 10, 0, undefined, 40], [9, 10, 1, undefined, 45], [10, 10, 2, undefined, 20], [11, 10, 1, undefined, 10], [12, 10, 0, undefined, 5], [13, 10, 1, undefined, 70], [14, 10, 2, undefined, 80]]);
const gs = OV.guesses(tqh);
snap('guesses', [gs, OV.guesses(hz(72, [])), OV.guesses({ bin: 5, el: [5, 5], tq: [100, 0] })]);
snap('review', [OV.reviewText(gs, 5), OV.reviewText([], 5), OV.reviewText([{ i: 0, q: 59 }, { i: 1, q: 60 }], 2.5), OV.reviewListHtml(gs, tqh), OV.reviewListHtml([], tqh), OV.reviewListHtml(gs.slice(0, 3), tqh), OV.reviewListHtml(gs.slice(0, 8), tqh), OV.reviewListHtml(gs.slice(0, 9), tqh)]);
snap('tick colours', [-1, 0, 59, 60, 61, 100, 101, 102].map(OV.tickColor));
const D = [{ m: 2, label: 'Light' }, { m: 4, label: 'Medium' }];
const defs = { depth: 4, decid_bare: 0.5, decid_leaf: 2, evergreen: 3 };
snap('loss form', [OV.lossForm({}, defs, D), OV.lossForm({ lossTable: { depth: 2 } }, defs, D), OV.lossForm({ lossTable: { depth: 3 } }, defs, D), OV.lossForm({ lossTable: { depth: '2' } }, defs, D), OV.lossForm({ lossTable: { evergreen: 9 } }, defs, []), OV.depthOptions(D), OV.depthOptions([])]);
const lossDb = (d, f, s, t) => d * 10 + f / 100 + (s === 'bare' ? 0.04 : s === 'leaf' ? 0.46 : 0.9) + (t ? 0.5 : 0);
snap('loss now', [OV.lossNowText({ freq: 432, maxLoss: 2 }, lossDb), OV.lossNowText({}, lossDb), OV.lossNowText({ freq: 0, maxLoss: 0 }, lossDb), OV.lossNowText({ freq: 144, maxLoss: null, lossTable: { a: 1 } }, lossDb), OV.lossNowText({ freq: 144, maxLoss: undefined }, lossDb)]);
snap('loss table from boxes', [{ depth: '4', bare: '0.5', leaf: '2', ever: '3' }, { depth: '-4', bare: '-1', leaf: 'x', ever: '' }, { depth: '0', bare: '0', leaf: '0', ever: '0' }, {}, { depth: '1e1', bare: ' 7 ', leaf: '0.25', ever: '-0' }, { depth: 5, bare: 6, leaf: 7, ever: 8 }].map(OV.lossTableFrom));
snap('brush', [[10, 5], [5, 5], [20, 5], [4, 5], [0, 5], [1, 5], [30, 5], [10, 2.5], [15, 5], [7.5, 5], [12.5, 5], [12.4999, 5], [25, 5], [100, 360 / 72]].map(([b, bin]) => OV.brushHalf(b, bin)));
const dpw = () => ({ el: [3, 3, 3, 3, 3, 3], ty: [2, 2, 2, 2, 2, 2], dp: [1, 1, 1, 1, 1, 1] });
const cell = (o, w) => { const work = w || { el: new Array(6).fill(3), ty: new Array(6).fill(2) }; OV.paintCell(work, 2, o); return clone(work); };
snap('paint cell', [cell({ el: 1, type: '1', depth: 5 }, dpw()), cell({ el: 1, type: '2', depth: 5 }), cell({ el: 1, type: '0', depth: 5 }), cell({ el: 0.99, type: '1', depth: 5 }, dpw()), cell({ el: 1, type: '1', depth: 2 }, dpw()), cell({ el: 0.99, type: 'keep', depth: 5 }), cell({ el: 1, type: 'keep', depth: 5 }), cell({ el: 1.01, type: '0', depth: 5 }), cell({ el: 20, type: '1', depth: 7 }), cell({ el: 20, type: '2', depth: 0 }), cell({ el: 0, type: '2', depth: 4 }), cell({ el: 0.5, type: '1', depth: 4 }, { el: [3, 3, 3, 3, 3, 3], ty: [2, 2, 2, 2, 2, 2], dp: [1, 1, 1, 1, 1, 1] }),
  cell({ el: 30, type: '1', depth: 6 }, { el: [3, 3, 3, 3, 3, 3], ty: [2, 2, 2, 2, 2, 2], dp: [1, 1, 1, 1, 1, 1] }), cell({ el: 30, type: '0', depth: 6 }, { el: [3, 3, 3, 3, 3, 3], ty: [2, 2, 2, 2, 2, 2], dp: [1, 1, 1, 1, 1, 1] }), cell({ el: 30, type: 'keep', depth: 6 }, { el: [3, 3, 3, 3, 3, 3], ty: [2, 2, 2, 2, 2, 2], dp: [1, 1, 1, 1, 1, 1] }), cell({ el: 2, type: 'keep', depth: 6 }, { el: [3, 3, 3, 3, 3, 3] }), cell({ el: 0, type: 'keep', depth: 6 }, { el: [3, 3, 3, 3, 3, 3], dp: [1, 1, 1, 1, 1, 1] })]);
const run = (c, from, half, o, w) => { const work = w || { el: new Array(12).fill(1) }; const r = OV.paintRun(work, c, from, half, o); return [r, clone(work)]; };
snap('paint run', [run(5, null, 0, { el: 9, type: '1', depth: 3 }), run(5, 2, 1, { el: 9, type: '2', depth: 3 }), run(2, 5, 1, { el: 9, type: 'keep', depth: 3 }), run(0, 10, 1, { el: 9, type: '0', depth: 3 }), run(11, 1, 2, { el: 9, type: '1', depth: 3 }), run(0, null, 2, { el: 9, type: '1', depth: 3 }), run(11, null, 1, { el: 9, type: 'keep', depth: 3 }), run(3, 3, 0, { el: 0, type: '1', depth: 3 }), run(4, null, 3, { el: 9, type: '2', depth: 1 }), run(6, 0, 0, { el: 9, type: '2', depth: 1 }, { el: new Array(12).fill(1), ty: new Array(12).fill(1) }), run(1, 0, 0, { el: 5, type: '1', depth: 1 }, { el: new Array(12).fill(1) })]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All obstruction view snapshot tests passed');
