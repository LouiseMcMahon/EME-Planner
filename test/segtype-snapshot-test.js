// Exact outputs of js/segtype.js (camera AI logic) for many varied inputs, compared with stored snapshots (see test/snap.js).
// The inputs are SYNTHETIC and seeded: they pin the arithmetic, they say nothing about how well the network sees real gardens.
// Run: node test/segtype-snapshot-test.js
const G = require('../js/segtype.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
let seed = 4242; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

snap('constants', [G.MODEL, G.RUNTIME, G.GROUPS, G.BAND, G.RUN, G.MIN_VOTES, G.MIN_FOLIAGE_CONF, G.UNSURE_BELOW, G.VOTE_CAP, G.NCLASS, G.EVERGREEN, [G.SKY, G.SOLID, G.FOLIAGE, G.OTHER]]);
snap('lookup table', Array.from(G.lut()));
snap('input sizes', [[240, 320], [320, 240], [360, 270], [270, 360], [100, 100], [1000, 4], [4, 1000], [33, 700], [383, 384], [1280, 720]].map(([w, h]) => G.inputDims(w, h)));

// network input: random pictures of several shapes resized up, down and sideways
const picture = (W, H) => { const a = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < a.length; i++) a[i] = i % 4 === 3 ? 255 : Math.floor(rnd() * 256); return a; };
const tensors = [[5, 4, 8, 8], [8, 6, 4, 3], [3, 7, 6, 6], [7, 3, 3, 9], [1, 1, 2, 2], [6, 6, 6, 6], [9, 5, 5, 5], [4, 9, 8, 4]].map(([W, H, tw, th]) => {
  const t = G.frameTensor(picture(W, H), W, H, tw, th);
  return { W, H, tw, th, n: t.length, v: Array.from(t, v => +v.toFixed(6)) };
});
snap('frame tensors', tensors);

// scores -> labels, including ties (the first class wins) and negative scores
const labelCases = [[3, 5], [4, 7], [2, 9], [5, 3], [1, 6]].map(([C, hw]) => {
  const scores = Float32Array.from({ length: C * hw }, () => Math.round(rnd() * 8 - 4));
  const table = Uint8Array.from({ length: C }, (_, i) => i % 4);
  return { C, hw, grid: Array.from(G.labelGrid(scores, C, hw, table)) };
});
snap('label grids', labelCases);

// skyline and votes over random label grids, several grid and picture sizes
const randomGrid = (gw, gh, mode) => Uint8Array.from({ length: gw * gh }, (_, i) => {
  const y = Math.floor(i / gw), r = rnd();
  if (mode === 'sky') return y < gh / 3 ? G.SKY : 1 + Math.floor(r * 3) % 3;
  return Math.floor(r * 4);
});
const shapes = [[4, 10, 8, 5], [3, 12, 6, 4], [4, 10, 8, 100], [6, 8, 10, 64], [5, 5, 12, 50], [8, 6, 5, 90], [3, 12, 9, 120], [7, 7, 7, 77]];
const lines = [], votes = [];
for (const [gw, gh, W, H] of shapes) for (const mode of ['sky', 'mixed']) {
  const grid = randomGrid(gw, gh, mode);
  lines.push({ gw, gh, W, H, mode, tops: Array.from(G.skylineTops(grid, gw, gh, W, H)) });
  const v = G.columnVotes(grid, gw, gh, W, H);
  votes.push({ gw, gh, W, H, mode, tops: Array.from(v.tops), counts: Array.from(v.counts) });
}
snap('skylines', lines);
snap('column votes', votes);
// a column whose skyline sits at rows 1 and H-1 exactly (the limits of "no votes")
const edge = (rows) => { const gw = 2, gh = 10, g = new Uint8Array(gw * gh).fill(G.SKY); for (let y = rows; y < gh; y++) { g[y * gw] = G.SOLID; g[y * gw + 1] = G.FOLIAGE; } return G.columnVotes(g, gw, gh, 2, 10); };
snap('column votes at the edges of the picture', [0, 1, 2, 8, 9, 10].map(r => { const v = edge(r); return { r, tops: Array.from(v.tops), counts: Array.from(v.counts) }; }));

// decisions for every small vote triple
const decisions = [];
for (let a = 0; a <= 10; a += 1) for (let b = 0; b <= 10; b += 1) for (const c of [0, 1, 3, 6]) decisions.push([a, b, c, G.decide([a, b, c])]);
// a skyline exactly one pixel above the bottom (grid finer than the picture): it is the edge of the picture, so it gets no votes
const fine = (found, H) => { const gw = 2, gh = 10, g = new Uint8Array(gw * gh).fill(G.SKY); for (let y = found; y < gh; y++) { g[y * gw] = G.SOLID; g[y * gw + 1] = G.FOLIAGE; } const v = G.columnVotes(g, gw, gh, 2, H); return [Array.from(v.tops), Array.from(v.counts)]; };
snap('column votes with a grid finer than the picture', [[8, 5], [7, 5], [6, 5], [8, 4], [8, 6], [2, 4]].map(([f, H]) => fine(f, H)));
snap('decisions', decisions);

// wording and checks
const phases = ['loading', 'starting', 'ready', 'error', 'idle'];
snap('status wording', [].concat(...phases.map(phase => [{ enabled: true, phase, pct: 37.6, error: 'it broke', ms: 0 }, { enabled: true, phase, pct: 100, error: 'x', ms: 212 }, { enabled: false, phase, pct: 0, error: '', ms: 5 }]).map(list => list.map(s => G.statusText(s)))));
snap('hex of bytes', [G.hex(Uint8Array.from([0, 1, 9, 10, 15, 16, 17, 127, 128, 254, 255]).buffer), G.hex(new Uint8Array(0).buffer), G.hex(Uint8Array.from([171, 205]).buffer)]);
snap('model check', [[G.MODEL.bytes, G.MODEL.sha256], [G.MODEL.bytes + 1, G.MODEL.sha256], [G.MODEL.bytes, G.MODEL.sha256.slice(1) + '0'], [0, ''], [G.MODEL.bytes, ''], [0, G.MODEL.sha256]].map(([n, h]) => G.modelOk(n, h)));

if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All segtype snapshot tests passed');
