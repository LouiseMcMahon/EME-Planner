// Exact state and answers of js/scanner.js (the live skyline scanner) after chosen frames, compared with stored snapshots (see test/snap.js).
// Run: node test/scanner-snapshot-test.js
const O = require('../js/orient.js'), { SkylineScanner } = require('../js/scanner.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const W = 20, H = 40, fpx = 30, NF = 8;
const state = sc => sc.cells.map(c => ({ vals: c.vals, lows: c.lows, fs: Array.from(c.fs), fn: c.fn, tag: c.tag === undefined ? 'undefined' : c.tag }));
const frame = (ys, beta, alpha, o) => Object.assign({ ys: Float32Array.from(ys), W: ys.length, H, fpx, basis: O.cameraBasis(alpha || 0, beta, 0, 0), offset: 0 }, o);
const flat = (n, y) => new Array(n).fill(y);
const rampY = (n, a, b) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));
const run = (bin, frames) => { const sc = new SkylineScanner(bin), rets = frames.map(f => sc.addFrame(f)); return { rets, state: state(sc), values: Array.from({ length: sc.n }, (_, i) => sc.value(i)), cov: sc.coverage() }; };

snap('construction', [new SkylineScanner().bin, new SkylineScanner().n, new SkylineScanner(10).n, new SkylineScanner(2.5).n, state(new SkylineScanner(90)), new SkylineScanner(7.5).cells.length]);
// where the picture's columns point: sky to the bottom, above/below the horizon, cut off by the top, an exact skyline
const rows = [[H], [H - 1], [H - 2], [H - 1.5], [2], [1], [0], [1.5], [0.5], [20], [20.5], [3], [rampY(W, 0, H)], [rampY(W, 30, 5)], [flat(W, 38).map((v, i) => (i % 2 ? 1 : v))]];
const frames = [];
for (const r of rows) { const ys = Array.isArray(r[0]) ? r[0] : flat(W, r[0]); for (const beta of [60, 75, 85, 90, 95, 110, 150]) frames.push(frame(ys, beta, 40)); }
snap('single frames', frames.map(f => run(5, [f])));
snap('offsets and bins', [[5, 0], [5, 350], [5, 33.3], [10, 0], [10, 355], [2.5, 12], [30, 45], [5, -20], [5, 725]].map(([bin, offset]) => run(bin, [frame(rampY(W, 30, 5), 100, 10, { offset }), frame(rampY(W, 12, 30), 90, 80, { offset })])));
// several frames: median of the kept readings, the cap of 30, clipped readings, exact versus clipped on the same bin
const many = (k, mk) => Array.from({ length: k }, (_, i) => mk(i));
snap('repeated frames', [1, 2, 3, 4, 5, 29, 30, 31, 32, 45].map(k => run(5, many(k, i => frame(flat(W, 15 + (i % 7)), 95, 10)))));
snap('clipped then exact', [run(5, [frame(flat(W, 0), 120, 0), frame(flat(W, 25), 120, 0)]), run(5, [frame(flat(W, 25), 120, 0), frame(flat(W, 0), 120, 0)]), run(5, [frame(flat(W, 0), 120, 0), frame(flat(W, 0), 100, 0)]),
  run(5, [frame(flat(W, 25), 100, 0), frame(flat(W, 1), 125, 0), frame(flat(W, 1), 100, 0)]), run(5, [frame(rampY(W, 1, 30), 100, 0)]), run(5, [frame([...flat(10, 1), ...flat(10, 20)], 100, 0)]), run(5, [frame(flat(W, 1), 100, 0), frame(flat(W, 1), 100, 0), frame(flat(W, 1), 100, 0), frame(flat(W, 25), 100, 0)])]);
// image features: only columns with a positive last feature count, bins need three columns, tags, halving after 300 frames
const cfOf = (W2, fn) => { const cf = new Float32Array(W2 * NF); for (let x = 0; x < W2; x++) for (let j = 0; j < NF; j++) cf[x * NF + j] = fn(x, j); return cf; };
const cfA = cfOf(W, (x, j) => (j === 7 ? 1 : (x + 1) * (j + 1) / 10)), cfZero = cfOf(W, () => 0), cfNeg = cfOf(W, (x, j) => (j === 7 ? -1 : 3));
const withCf = (cf, tag, extra) => frame(rampY(W, 30, 8), 100, 10, Object.assign({ cf, tag }, extra));
snap('features', [run(5, [withCf(cfA)]), run(5, [withCf(cfA, 1)]), run(5, [withCf(cfA, 0)]), run(5, [withCf(cfA, null)]), run(5, [withCf(cfA, 2), withCf(cfA)]), run(5, [withCf(cfA, 2), withCf(cfA, null)]), run(5, [withCf(cfA, 1), withCf(cfA, 0)]), run(5, [withCf(cfZero, 1)]), run(5, [withCf(cfNeg)]), run(10, [withCf(cfA), withCf(cfA, 1)]), run(5, [withCf(cfA, undefined)]),
  run(5, [frame(flat(W, 1), 100, 0, { cf: cfA })]), run(2.5, [withCf(cfA, 2)]), run(30, [withCf(cfA, 1)])]);
const featRets = (() => { const sc = new SkylineScanner(5), r = []; for (let i = 0; i < 3; i++) r.push(sc.addFrame(withCf(cfA, i === 1 ? 2 : undefined))); return [r, state(sc), sc.meanFeat(0), sc.meanFeat(8), sc.meanFeat(20)]; })();
snap('feature returns', featRets);
const longRun = (n, tagAt) => { const sc = new SkylineScanner(5); for (let i = 0; i < n; i++) sc.addFrame(withCf(cfA, i === tagAt ? 1 : undefined)); return [state(sc), sc.meanFeat(10), sc.meanFeat(11)]; };
snap('long runs of features', [longRun(299, -1), longRun(300, -1), longRun(301, -1), longRun(302, 5), longRun(305, 300), longRun(2, -1), longRun(3, -1)]);
const meanAll = k => { const sc = new SkylineScanner(5); for (let i = 0; i < k; i++) sc.addFrame(withCf(cfA)); return [sc.cells.map(c => c.fn), Array.from({ length: sc.n }, (_, i) => sc.meanFeat(i))]; };
snap('mean feature after n frames', [1, 2, 3, 4].map(meanAll));
// the same bin read exactly and cut off at the same height (both zero: the camera looks down)
const half = Array.from({ length: W }, (_, i) => (i % 2 ? 0 : 20));
snap('exact equal to clipped', [run(5, [frame(half, 30, 0)]), run(5, [frame(half, 30, 0), frame(half, 30, 0)]), run(5, [frame(half, 40, 100)])]);
// the tagger: three columns exactly
const cf3 = cfOf(3, (x, j) => (j === 7 ? 1 : x + j)), cf2 = cfOf(2, (x, j) => (j === 7 ? 1 : x + j));
snap('three columns', [3, 2].map(n => { const sc = new SkylineScanner(90), r = sc.addFrame(Object.assign(frame(flat(n, 20), 95, 0), { cf: n === 3 ? cf3 : cf2, tag: 1 })); return [r, state(sc)]; }));
// marking
const mark = (bin, az, el, w) => { const sc = new SkylineScanner(bin); sc.addFrame(frame(flat(W, 10), 95, 0)); sc.markExact(az, el, w); return [state(sc), Array.from({ length: sc.n }, (_, i) => sc.value(i))]; };
snap('markExact', [mark(5, 100, 20), mark(5, 0, 20), mark(5, 359, 15, 4), mark(5, 180, -5), mark(5, 180, 0), mark(10, 90, 30, 20), mark(10, 95, 30, 19.99), mark(5, 100, 20, 10), mark(5, 100, 20, 9.9), mark(5, 100, 20, 0), mark(5, 102.5, 20, 5), mark(5, 102.5, 20, 4.99), mark(5, 177.51, 8, 5), mark(5, 177.5, 8, 5), mark(5, 182.4, 8, 5), mark(5, 180, 8, 30), mark(30, 15, 8, 10), mark(5, 360, 8, 10), mark(5, -10, 8, 10), mark(5, 725, 8, 10), mark(2.5, 100, 8, 1)]);
// value(): few/ok/up, with lows
const fake = (vals, lows) => { const sc = new SkylineScanner(90); sc.cells[0].vals = vals; sc.cells[0].lows = lows; return [sc.value(0), sc.coverage()]; };
snap('value', [fake([], 0), fake([], 5), fake([3], 0), fake([3, 5], 0), fake([3, 5, 1], 0), fake([3, 5, 1, 9], 0), fake([3, 5, 1, 9, 2], 0), fake([5, 1, 9, 2, 8, 7], 0), fake([4, 4, 4, 4], 5), fake([4, 4, 4, 4], 5.001), fake([4, 4, 4, 4], 4.999), fake([4, 4, 4, 4], 6), fake([4, 4, 4, 4], 0), fake([4, 4, 4, 4], 3), fake([2], 3), fake([2], 3.5), fake([2], 2.5), fake([0], 1), fake([0], 1.1), fake([], 0.5), fake([], 0.0001), fake([7, 1], 1), fake([1, 7, 3], 4), fake([1, 7, 3, 5], 9)]);
// answers with a model
const model = { predict: f => ({ conf: Math.min(1, Math.max(0, f[0] / 10)), best: f[1] > 5 ? 2 : f[1] > 3 ? 1 : 0 }) };
const scanned = () => { const sc = new SkylineScanner(10); for (let i = 0; i < 4; i++) sc.addFrame(withCf(cfOf(W, (x, j) => (j === 7 ? 1 : (x + 1) * (j + 2) / 7 + i), i === 0 ? undefined : undefined))); sc.cells[2].tag = 1; sc.cells[3].tag = 0; sc.cells[2].vals = [3, 3, 3, 3]; sc.cells[3].vals = [4]; sc.cells[4].tag = 2; return sc; };
const sc4 = scanned(), ex = Array.from({ length: 36 }, (_, i) => (i % 5 === 0 ? null : i % 3));
snap('types', [Array.from({ length: 36 }, (_, i) => sc4.typeFor(i, model)), Array.from({ length: 36 }, (_, i) => sc4.typeFor(i, null)), Array.from({ length: 36 }, (_, i) => sc4.typeFor(i)), sc4.toConf(model, true, undefined), sc4.toConf(model, false, undefined), sc4.toConf(model, true, ex), sc4.toConf(model, false, ex), sc4.toConf(null, true, ex), sc4.toConf(model, true, Array.from({ length: 36 }, (_, i) => (i % 4 === 0 ? undefined : 50))),
  sc4.toTypes(model, true, undefined), sc4.toTypes(model, false, undefined), sc4.toTypes(model, true, ex), sc4.toTypes(model, false, ex), sc4.toTypes(null, true, ex)]);
snap('horizon merge', [sc4.toHorizon(), sc4.toHorizon(Array.from({ length: 36 }, (_, i) => i)), sc4.toHorizon(Array.from({ length: 36 }, () => 0.3))]);
const sc5 = new SkylineScanner(10); sc5.cells[0].vals = [1.24, 1.25, 1.26, 1.74]; sc5.cells[1].vals = [2.75]; sc5.cells[2].vals = [0.24]; sc5.cells[3].lows = 4.76;
snap('rounding', [sc5.toHorizon(), sc5.toHorizon(new Array(36).fill(9))]);
const sc6 = new SkylineScanner(10); sc6.addFrame(frame(flat(W, 10), 95, 0)); sc6.addFrame(frame(rampY(W, 1, 30), 120, 100)); const before = state(sc6); sc6.reset();
snap('reset and coverage', [before, state(sc6), sc6.coverage(), run(5, [frame(rampY(W, 5, 35), 100, 0), frame(rampY(W, 5, 35), 100, 0), frame(rampY(W, 5, 35), 100, 0), frame(rampY(W, 5, 35), 100, 0)]).cov]);
snap('analyze', [Array.from(new SkylineScanner().analyze((() => { const d = new Uint8ClampedArray(5 * 40 * 4); for (let x = 0; x < 5; x++) for (let y = 0; y < 40; y++) { const i = (y * 5 + x) * 4, dark = y > (x === 2 ? 5 : 20); d[i] = dark ? 20 : 120; d[i + 1] = dark ? 50 : 170; d[i + 2] = dark ? 20 : 235; d[i + 3] = 255; } return d; })(), 5, 40, 100))]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All scanner snapshot tests passed');
