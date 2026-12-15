// Camera AI obstruction typing (js/segtype.js): label grouping, skyline from labels, per-direction votes, the unsure rule, and how the scanner
// stores votes and ranks them against your tags and the older suggester. Run: node test/segtype-test.js
// The label grids here are SYNTHETIC: they prove the logic, not the accuracy of the network (see data.html section 7 for that).
const G = require('../js/segtype.js'), O = require('../js/orient.js'), { SkylineScanner } = require('../js/scanner.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const { SKY, SOLID, FOLIAGE, OTHER } = G;

// ---- class groups ----
const t = G.lut();
check('lut has one entry per ADE20K class', t.length === 150);
check('sky class is sky', t[2] === SKY);
check('wall and building are solid', t[0] === SOLID && t[1] === SOLID);
check('tree, plant and grass are foliage', t[4] === FOLIAGE && t[17] === FOLIAGE && t[9] === FOLIAGE);
check('an unlisted class (person) is other', t[12] === OTHER);
const all = [].concat(G.GROUPS.sky, G.GROUPS.solid, G.GROUPS.foliage);
check('no class is in two groups, all are valid', new Set(all).size === all.length && all.every(i => i >= 0 && i < 150));

// ---- network input size ----
check('input dims keep the long side near the target, multiples of 32', JSON.stringify(G.inputDims(240, 320)) === '{"w":288,"h":384}', JSON.stringify(G.inputDims(240, 320)));
check('input dims for a landscape frame', JSON.stringify(G.inputDims(320, 240)) === '{"w":384,"h":288}');
check('input dims never go below 32', G.inputDims(1000, 4).h === 32);

// ---- frame -> tensor ----
const px = (w, h, f) => { const a = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { const c = f(i % w, Math.floor(i / w)); a.set([c[0], c[1], c[2], 255], i * 4); } return a; };
const tens = G.frameTensor(px(2, 2, () => [255, 0, 128]), 2, 2, 2, 2);
const near = (a, b) => Math.abs(a - b) < 1e-4;
check('tensor is planar RGB, normalised with mean and std', tens.length === 12 && near(tens[0], (1 - 0.485) / 0.229) && near(tens[4], (0 - 0.456) / 0.224) && near(tens[8], (128 / 255 - 0.406) / 0.225), Array.from(tens).slice(0, 9).join());
const up = G.frameTensor(px(2, 1, x => [x * 200, 0, 0]), 2, 1, 4, 2);
check('tensor resize blends neighbouring pixels (bilinear) and clamps at the edges', near(up[0], (0 - 0.485) / 0.229) && up[1] > up[0] && up[1] < up[3] && near(up[3], (200 / 255 - 0.485) / 0.229), Array.from(up).slice(0, 4).join());
const tall = G.frameTensor(px(1, 2, (x, y) => [y * 100, 0, 0]), 1, 2, 1, 4);
check('tensor resize works vertically too', tall[0] < tall[1] && tall[1] < tall[2] && tall[2] < tall[3]);

// ---- scores -> labels ----
const C = 3, hw = 2, sc = new Float32Array([0, 5, /* class0 */ 9, 1, /* class1 */ 0, 2]);   // cell 0: class 1 wins, cell 1: class 0 wins ... (class2 loses)
const tbl = Uint8Array.from([SOLID, FOLIAGE, SKY]);
const lg = G.labelGrid(sc, C, hw, tbl);
check('label grid picks the best class per cell and maps it to a group', lg[0] === FOLIAGE && lg[1] === SOLID, Array.from(lg).join());
check('a negative score can still win when all are negative', G.labelGrid(new Float32Array([-5, -1, -3, -2]), 2, 2, Uint8Array.from([SOLID, SKY]))[0] === SKY);

// ---- skyline and votes ----
const gw = 4, gh = 10, W = 8, H = 100;
const grid = (f) => { const g = new Uint8Array(gw * gh); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) g[y * gw + x] = f(x, y); return g; };
const flatSky = grid((x, y) => (y < 4 ? SKY : FOLIAGE));
const tops = G.skylineTops(flatSky, gw, gh, W, H);
check('skyline is the first row with two non-sky cells in a row', tops.every(v => v === 40), Array.from(tops).join());
const single = grid((x, y) => (y === 3 ? SOLID : y < 6 ? SKY : FOLIAGE));
check('one stray non-sky cell does not start the skyline', G.skylineTops(single, gw, gh, W, H).every(v => v === 60));
check('an all-sky column has its skyline at the bottom of the frame', G.skylineTops(grid(() => SKY), gw, gh, W, H).every(v => v === H));
check('a column that is non-sky from the top starts at row 0', G.skylineTops(grid(() => SOLID), gw, gh, W, H).every(v => v === 0));
const step = G.skylineTops(grid((x, y) => (y < (x < 2 ? 3 : 6) ? SKY : SOLID)), gw, gh, W, H);
check('each image column reads its own grid column', step[0] === 30 && step[7] === 60 && step[1] === 30 && step[6] === 60, Array.from(step).join());
const cv = G.columnVotes(flatSky, gw, gh, W, H);
check('votes count the labels in the band under the skyline (15% of the frame)', cv.counts[0] === 0 && cv.counts[1] === 2 && cv.counts[2] === 0, Array.from(cv.counts).slice(0, 3).join());
const mixed = grid((x, y) => (y < 4 ? SKY : y === 4 ? SOLID : y === 5 ? OTHER : FOLIAGE));
const cm = G.columnVotes(mixed, gw, gh, W, H);
check('solid and other are counted separately', cm.counts[0] === 1 && cm.counts[1] === 0 && cm.counts[2] === 1, Array.from(cm.counts).slice(0, 3).join());
check('solid, foliage and other columns are told apart', G.columnVotes(grid((x, y) => (y < 4 ? SKY : y === 4 ? SOLID : FOLIAGE)), gw, gh, W, H).counts.slice(0, 3).join() === '1,1,0');
const nosky = G.columnVotes(grid(() => SKY), gw, gh, W, H);
check('a column with no obstruction gets no votes', nosky.counts.every(v => v === 0));
const top = G.columnVotes(grid(() => SOLID), gw, gh, W, H);
check('a column that is obstructed from the very top gets no votes (the skyline is above the frame)', top.counts.every(v => v === 0));

// ---- the decision ----
check('too few votes means no opinion', G.decide([1, 1, 0]) === null && G.decide([0, 0, 0]) === null);
check('exactly the minimum votes is enough', G.decide([3, 0, 0]) !== null);
let d = G.decide([0, 10, 0]);
check('all foliage votes give evergreen at full confidence, not unsure', d.ty === 2 && d.conf === 1 && d.unsure === false && d.best === 2);
d = G.decide([10, 0, 0]);
check('all solid votes give solid', d.ty === 0 && d.conf === 1 && d.best === 0);
d = G.decide([4, 6, 0]);
check('60% foliage is called foliage and is unsure (below 70%)', d.ty === 2 && d.unsure === true && Math.abs(d.conf - 0.6) < 1e-9);
d = G.decide([41, 59, 0]);
check('under 60% foliage falls back to solid but remembers what it thought', d.ty === 0 && d.best === 2 && d.unsure === true);
d = G.decide([3, 7, 0]);
check('70% is not unsure', d.unsure === false && d.ty === 2);
d = G.decide([5, 5, 0]);
check('a tie goes to solid', d.ty === 0 && d.best === 0);
d = G.decide([2, 2, 6]);
check('mostly "other" labels never make a foliage call', d.ty === 0 && d.best === 0 && d.unsure === true);
d = G.decide([0, 4, 6]);
check('foliage that is outvoted by other is not foliage', d.ty === 0);

// ---- scanner: votes per direction, and who wins ----
const Wf = 8, Hf = 40, fpx = 30;
const frame = (sv, extra) => Object.assign({ ys: new Float32Array(Wf).fill(20), W: Wf, H: Hf, fpx, basis: O.cameraBasis(40, 90, 0, 0), offset: 0, sv }, extra);
const svAll = (a, b, c) => { const v = new Float32Array(Wf * 3); for (let x = 0; x < Wf; x++) { v[x * 3] = a; v[x * 3 + 1] = b; v[x * 3 + 2] = c; } return v; };
const sc1 = new SkylineScanner(5); sc1.addVotes(frame(svAll(0, 5, 0)));
const bi = sc1.cells.findIndex(c => c.sv[1] > 0);
check('votes land in the bins the columns point at', bi >= 0 && sc1.cells.filter(c => c.sv[1] > 0).length >= 1 && sc1.cells[bi].sv[0] === 0);
const tf = sc1.typeFor(bi, null);
check('the scanner reports foliage from the votes, source seg, with no classic model', tf && tf.source === 'seg' && tf.ty === 2 && tf.conf === 1, JSON.stringify(tf));
check('with suggestions off the votes are ignored', sc1.typeFor(bi, null, false) === null);
sc1.cells[bi].tag = 0;
check('your tag beats the votes', sc1.typeFor(bi, null).source === 'tag' && sc1.typeFor(bi, null).ty === 0);
const sc2 = new SkylineScanner(5); sc2.addVotes(frame(svAll(5, 0, 0)));
check('solid votes are saved as type 0', sc2.toTypes(null, true).filter((v, i) => sc2.value(i).el !== null && sc2.typeFor(i, null) && sc2.typeFor(i, null).source === 'seg').every(v => v === 0));
const sc3 = new SkylineScanner(5); sc3.addFrame(frame(undefined)); sc3.addVotes(frame(svAll(0, 5, 0)));
const bj = sc3.cells.findIndex(c => c.sv[1] > 0);
check('saved types and confidences use the votes', sc3.toTypes(null, true)[bj] === 2 && sc3.toConf(null, true)[bj] === 100 && sc3.toTypes(null, false)[bj] === 0 && sc3.toConf(null, false)[bj] === -1);
sc3.cells[bj].tag = 1;
check('a tagged direction is saved as tagged (conf 101)', sc3.toConf(null, true)[bj] === 101 && sc3.toTypes(null, true)[bj] === 1);
const sc4 = new SkylineScanner(5); for (let i = 0; i < 400; i++) sc4.addVotes(frame(svAll(0, 5, 0)));
const bk = sc4.cells.findIndex(c => c.sv[1] > 0), tot = sc4.cells[bk].sv.reduce((a, b) => a + b, 0);
check('votes are halved when they pass the cap, so they never grow without limit', tot <= G.VOTE_CAP && tot > G.VOTE_CAP / 2, String(tot));
const sc5 = new SkylineScanner(5); sc5.addFrame(frame(undefined));
check('a frame without votes leaves the cells alone', sc5.cells.every(c => c.sv.every(v => v === 0)));
const sc6 = new SkylineScanner(5); sc6.addVotes(frame(svAll(0, 5, 0), { ys: new Float32Array(Wf).fill(0) }));
check('columns cut off by the top of the picture add no votes', sc6.cells.every(c => c.sv.every(v => v === 0)));
sc6.reset(); check('reset clears votes', sc6.cells.every(c => c.sv.length === 3 && c.sv.every(v => v === 0)));

// ---- the votes land in exactly the bins the columns point at, with the offset, and the totals are halved only past the cap ----
const Pz = require('../js/orient.js');
const poses = [[40, 90, 0, 0, 0], [10, 70, 5, 0, 77], [300, 110, 0, 90, 123], [200, 60, 0, 0, 350]];
for (const [alpha, beta, gamma, scr, offset] of poses) {
  const basis = O.cameraBasis(alpha, beta, gamma, scr), ys = new Float32Array(Wf).fill(20), fx = 10, sv = new Float32Array(Wf * 3).map((_, i) => i + 1);
  const sc7 = new SkylineScanner(5); sc7.addVotes({ ys, W: Wf, H: Hf, fpx: fx, basis, offset, sv });
  const want = Array.from({ length: sc7.n }, () => [0, 0, 0]);
  for (let x = 0; x < Wf; x++) {
    const r = Pz.pixelRay(basis, x + 0.5, 20, Wf / 2, Hf / 2, fx), b = Math.floor(Pz.norm360(r.az + offset) / 5) % sc7.n;
    for (let k = 0; k < 3; k++) want[b][k] += sv[x * 3 + k];
  }
  check('votes go to the bins the columns point at (pose ' + [alpha, beta, offset] + ')', sc7.cells.every((c, b) => c.sv.every((v, k) => v === want[b][k])), JSON.stringify(sc7.cells.map(c => c.sv).filter(v => v[0] + v[1] + v[2] > 0)));
}
const capFrame = add => { const sc = new SkylineScanner(5), pre = [1000, 1000, 900]; sc.cells.forEach(c => { c.sv = pre.slice(); });
  const sv = new Float32Array(Wf * 3); sv.set(add, 0); sc.addVotes(frame(sv)); return sc.cells.find(c => c.sv[0] !== 1000); };
const capEq = capFrame([50, 40, 10]), capOver = capFrame([51, 40, 10]);
check('totals at exactly the cap are kept whole', capEq && capEq.sv.join() === '1050,1040,910', capEq && capEq.sv.join());
check('totals past the cap are halved, every part', capOver && capOver.sv.join() === '525.5,520,455', capOver && capOver.sv.join());

if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All segtype tests passed');
