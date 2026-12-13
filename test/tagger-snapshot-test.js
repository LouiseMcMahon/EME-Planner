// Exact numbers from js/tagger.js (column features, the soft-max model, decisions), compared with stored snapshots (see test/snap.js).
// Run: node test/tagger-snapshot-test.js
const T = require('../js/tagger.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const lcg = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const arr = a => Array.from(a);

snap('constants', [T.NF, T.NC, T.FEATURES, T.NAMES, T.PRIOR, T.MIN_CONF]);
// ---- column features ----
const pic = (W, H, seed, style) => { const r = lcg(seed), d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; let c;
    if (style === 'sky') c = [110 + r() * 20, 160 + r() * 20, 230 + r() * 20];
    else if (style === 'green') c = [30 + r() * 40, 90 + r() * 120, 30 + r() * 40];
    else if (style === 'warm') c = [150 + r() * 100, 80 + r() * 50, 40 + r() * 30];
    else if (style === 'mixed') c = y < H / 3 ? [120, 170, 235] : [r() * 255, r() * 255, r() * 255];
    else c = [r() * 255, r() * 255, r() * 255];
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
  return d; };
const lines = {
  flat: (W, H) => Array.from({ length: W }, () => H * 0.4), straight: (W, H) => Array.from({ length: W }, (_, i) => H * 0.3 + i * 0.1), jagged: (W, H) => Array.from({ length: W }, (_, i) => H * 0.4 + ((i * 37) % 11) - 5),
  wavy: (W, H) => Array.from({ length: W }, (_, i) => H * 0.4 + 6 * Math.sin(i / 3)), steps: (W, H) => Array.from({ length: W }, (_, i) => H * 0.35 + Math.floor(i / 8) * 3), edges: (W, H) => Array.from({ length: W }, (_, i) => [0, 1, 2, H - 4, H - 3, H - 2, H - 1, H][i % 8]) };
const cases = [];
for (const style of ['sky', 'green', 'warm', 'mixed', 'noise']) for (const line of ['flat', 'straight', 'jagged', 'wavy']) cases.push([40, 100, style, line, 100]);
for (const [W, H, style, line, vmin] of [[40, 100, 'mixed', 'steps', 100], [40, 100, 'mixed', 'edges', 100], [30, 20, 'green', 'flat', 50], [30, 40, 'noise', 'jagged', 200], [50, 200, 'mixed', 'wavy', 0], [27, 60, 'warm', 'straight', 255], [30, 6, 'noise', 'flat', 100], [30, 7, 'noise', 'flat', 100], [30, 8, 'noise', 'flat', 100], [30, 9, 'noise', 'flat', 100], [30, 400, 'noise', 'flat', 100], [30, 41, 'green', 'flat', 100], [30, 40, 'green', 'flat', 100], [17, 100, 'noise', 'straight', 100], [16, 100, 'noise', 'straight', 100], [26, 100, 'noise', 'straight', 100], [25, 100, 'noise', 'straight', 100], [40, 100, 'noise', 'flat', 1], [40, 100, 'sky', 'jagged', 255]]) cases.push([W, H, style, line, vmin]);
snap('column features', cases.map(([W, H, style, line, vmin], k) => { const ys = Float32Array.from(lines[line](W, H)); return arr(T.columnFeatures(pic(W, H, k + 1, style), W, H, ys, vmin)); }));
// skyline rows on and around the limits, exact heights
const edgeFeat = (W, H, y) => arr(T.columnFeatures(pic(W, H, 5, 'noise'), W, H, Float32Array.from({ length: W }, () => y), 100));
snap('skyline at the edges', [[20, 50, 0], [20, 50, 1], [20, 50, 1.4], [20, 50, 1.5], [20, 50, 2], [20, 50, 46], [20, 50, 46.4], [20, 50, 46.5], [20, 50, 47], [20, 50, 48], [20, 50, 49], [20, 20, 5], [20, 20, 14], [20, 20, 15], [20, 20, 17], [20, 20, 18]].map(a => edgeFeat(...a)));
// ---- straightness and roughness through the features: a line that bends a little ----
const bend = (dev, W, H) => Float32Array.from({ length: W }, (_, i) => H * 0.4 + (i === 12 ? dev : 0));
snap('straight line limits', [0, 0.1, 0.5, 0.59, 0.6, 0.61, 0.7, 1, 2].map(dev => arr(T.columnFeatures(pic(30, 100, 7, 'noise'), 30, 100, bend(dev, 30, 100), 100)).filter((v, i) => i % 8 === 6 || i % 8 === 5)));
// ---- model ----
const fv = [0.3, 0.7, 0.1, 0.2, 0.5, 0.4, 0.9, 1], fv2 = [0.9, 0.1, 0.8, 0.6, 0.0, 0.7, 0.0, 1], zero = new Array(8).fill(0);
const m0 = new T.TagModel();
snap('fresh model', [m0.w, m0.n, m0.predict(fv), m0.predict(fv2), m0.predict(zero), m0.toJSON(), new T.TagModel(null).n, new T.TagModel(undefined).n, new T.TagModel({}).n]);
const trained = new T.TagModel(); for (let i = 0; i < 40; i++) trained.learn(i % 2 ? fv : fv2, i % 3);
const afterOne = new T.TagModel(); afterOne.learn(fv, 1); const afterLr = new T.TagModel(); afterLr.learn(fv, 2, 0.5); const afterZero = new T.TagModel(); afterZero.learn(fv, 0, 0);
snap('learning', [trained.w, trained.n, trained.predict(fv), trained.predict(fv2), trained.toJSON(), afterOne.w, afterOne.n, afterLr.w, afterZero.w, afterZero.n]);
const big = new T.TagModel(); for (let i = 0; i < 400; i++) big.learn([5, 5, 5, 5, 5, 5, 5, 5], i % 3, 5);
snap('weights are clamped', [big.w, big.n]);
const rt = new T.TagModel(trained.toJSON());
snap('round trip', [rt.w, rt.n, rt.predict(fv), new T.TagModel(JSON.parse(JSON.stringify(trained))).n]);
const row = v => new Array(8).fill(v), good = [row(1), row(2), row(3)];
snap('constructor validation', [{ w: good, n: 7 }, { w: good, n: 'x' }, { w: good }, { w: good, n: NaN }, { w: good, n: Infinity }, { w: good, n: 0 }, { w: [row(50), row(-50), row(0)], n: 2 }, { w: [row(50.0001), row(0), row(0)], n: 2 }, { w: [row(0), row(-50.0001), row(0)], n: 2 }, { w: [row(0), row(0), row(50.0001)], n: 2 },
  { w: [row(1), row(1)], n: 1 }, { w: [row(1), row(1), row(1), row(1)], n: 1 }, { w: [row(1), row(1), new Array(7).fill(1)], n: 1 }, { w: [row(1), row(1), new Array(9).fill(1)], n: 1 }, { w: [row(1), row(1), row(NaN)], n: 1 }, { w: [row(1), row(1), row(Infinity)], n: 1 }, { w: [row(1), 'x', row(1)], n: 1 }, { w: 'abc', n: 1 }, { w: null, n: 1 }, { w: [row(1), row(1), row(-49.9999)], n: 4 }, [], 5, 'x'].map(j => { const m = new T.TagModel(j); return [m.w, m.n]; }));
const mj = new T.TagModel({ w: [[1.0004, 2.0005, 3.0006, -1.0004, -2.0005, 0.0004, 0.0005, 0.0006], row(0.1234), row(-9.8765)], n: 3 });
snap('json rounding', [mj.toJSON()]);
snap('exactly straight limit', [0, 2, 2.9, 3, 3.1, 4].map(dev => arr(T.columnFeatures(pic(30, 500, 7, 'noise'), 30, 500, Float32Array.from({ length: 30 }, (_, i) => 200 + (i === 12 ? dev : 0)), 100)).filter((v, i) => i % 8 === 6)));
snap('skyline values that are not numbers', [NaN, undefined, null, Infinity, -Infinity].map(v => arr(T.columnFeatures(pic(10, 50, 3, 'noise'), 10, 50, Array.from({ length: 10 }, (_, i) => (i % 2 ? v : 20)), 100))));
const jin = { w: [row(1), row(2), row(3)], n: 4 }, mcopy = new T.TagModel(jin); mcopy.w[0][0] = 999; mcopy.learn(fv, 1);
snap('the model owns its weights', [jin.w[0][0], mcopy.w[0][0], T.PRIOR[0][0]]);
const rs0 = new T.TagModel(trained.toJSON()); rs0.reset(); rs0.w[1][1] = 888; rs0.learn(fv, 2);
snap('reset copies the priors', [T.PRIOR[1][1], new T.TagModel().w[1][1], rs0.w[1][1]]);
const rs = new T.TagModel(trained.toJSON()); rs.reset(); snap('reset', [rs.w, rs.n]);
const mutated = new T.TagModel(); mutated.w[0][0] = 99; snap('copies of the priors', [new T.TagModel().w[0][0], T.PRIOR[0][0], mutated.w[0][0]]);
// ---- decisions ----
snap('decide', [[0, 0.5], [0, 0.4999], [0, 0.9], [1, 0.6], [1, 0.5999], [1, 0.61], [1, 0.3], [2, 0.6], [2, 0.5999], [2, 0.9], [2, 0.34], [0, 0], [1, 1], [2, 1]].map(([best, conf]) => T.decide({ best, conf })));
// ---- predict on odd inputs ----
snap('predict spread', [[10, 0, 0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 0, 0, 0], [-5, 5, -5, 5, -5, 5, -5, 1], [1, 1, 1, 1, 1, 1, 1, 1], [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0], [100, 0, 0, 0, 0, 0, 0, 0], [0, 100, 0, 0, 0, 0, 0, 0]].map(f => m0.predict(f)));

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All tagger snapshot tests passed');
