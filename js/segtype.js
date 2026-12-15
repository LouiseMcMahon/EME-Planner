/* Camera AI obstruction typing: the logic around a small pretrained segmentation network. No page access here: the network itself is run by
 * js/segworker.js and js/segrun.js; this file turns its output into "what is the obstruction in each direction".
 *
 * Model: SegFormer-B0 fine-tuned on ADE20K (150 classes), int8, run with ONNX Runtime Web. Its labels are grouped into sky / solid / foliage / other
 * (the grouping below is OUR assumption). It cannot tell deciduous from evergreen, so foliage is saved as evergreen: at 144 MHz and above that never
 * under-counts the loss (evergreen is never lighter than deciduous), and in winter, with no leaves, the difference is small. You can still tag a direction deciduous.
 * Training data and weights are non-commercial (see data.html section 7).
 */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? require('./photo.js') : root.Photo;
  const SKY = 0, SOLID = 1, FOLIAGE = 2, OTHER = 3, EVERGREEN = 2;
  const NCLASS = 150;
  // ADE20K class indices (0-based) grouped by what they mean for a radio path. Anything not listed is OTHER (ignored when deciding).
  const GROUPS = {
    sky: [2],
    // wall, building, house, skyscraper, tower, hovel, bridge, awning, screen door, door, windowpane, fence, railing, bar, pole, streetlight, barrel, car, road, earth, path, rock, mountain, hill
    solid: [0, 1, 25, 48, 84, 79, 61, 86, 58, 14, 8, 32, 38, 77, 93, 87, 111, 20, 6, 13, 52, 34, 16, 68],
    foliage: [4, 17, 9, 66, 72, 29, 46],                                                                     // tree, plant, grass, flower, palm, field, sand
  };
  // The packaged network (int8). The page checks the download against bytes and sha256 before using it.
  const MODEL = {
    file: 'models/segformer-b0-ade-int8.onnx', bytes: 4418863, sha256: '9a98d6daf3d926869ab8cc4c2ed7374a2bc23b889bb7ca3b0915d15e3c4756bb',
    longSide: 384, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225],
  };
  // The runtime's compiled code, fetched with the model (the worker loads it from the same place).
  const RUNTIME = { file: 'js/vendor/ort/ort-wasm-simd-threaded.wasm', bytes: 14848852 };
  const BAND = 0.15;           // rows below the skyline whose labels are counted, as a fraction of the frame height
  const RUN = 2;               // label cells in a row that must be non-sky for the skyline to start there
  const MIN_VOTES = 3;         // fewer label votes than this in a direction: no opinion
  const MIN_FOLIAGE_CONF = 0.6;   // a foliage call needs this share of the votes, otherwise the direction is saved as solid (which blocks fully)
  const UNSURE_BELOW = 0.7;    // below this share of the votes the readout says the guess is unsure
  const VOTE_CAP = 3000;       // a direction's votes are halved when they pass this, so new frames can still change an old opinion

  // class index -> group, as a lookup table
  function lut() {
    const t = new Uint8Array(NCLASS).fill(OTHER);
    for (const i of GROUPS.solid) t[i] = SOLID;
    for (const i of GROUPS.foliage) t[i] = FOLIAGE;
    for (const i of GROUPS.sky) t[i] = SKY;
    return t;
  }
  // Size the network sees for a W x H frame: the long side near MODEL.longSide, both sides a multiple of 32 (what the network needs).
  function inputDims(W, H) {
    const k = MODEL.longSide / Math.max(W, H), r = v => Math.max(32, Math.round(v * k / 32) * 32);
    return { w: r(W), h: r(H) };
  }
  const px = (rgba, W, y, x, c) => rgba[(y * W + x) * 4 + c];
  // RGBA pixels -> network input (3 planes, normalised), resized with bilinear sampling.
  function frameTensor(rgba, W, H, tw, th) {
    const n = tw * th, out = new Float32Array(3 * n);
    for (let y = 0; y < th; y++) {
      // Stryker disable next-line ArithmeticOperator: floor(sy) is at most H - 1 for any output size, so the clamp on y0 never bites (y1's does)
      const sy = Math.max(0, (y + 0.5) * H / th - 0.5), y0 = Math.min(H - 1, Math.floor(sy)), y1 = Math.min(H - 1, y0 + 1), fy = sy - y0;
      for (let x = 0; x < tw; x++) {
        // Stryker disable next-line ArithmeticOperator: floor(sx) is at most W - 1 for any output size, so the clamp on x0 never bites (x1's does)
        const sx = Math.max(0, (x + 0.5) * W / tw - 0.5), x0 = Math.min(W - 1, Math.floor(sx)), x1 = Math.min(W - 1, x0 + 1), fx = sx - x0;
        // Stryker disable next-line EqualityOperator: a fourth pass writes past the end of the typed array, which does nothing
        for (let c = 0; c < 3; c++) {
          const v = px(rgba, W, y0, x0, c) * (1 - fx) * (1 - fy) + px(rgba, W, y0, x1, c) * fx * (1 - fy)
            + px(rgba, W, y1, x0, c) * (1 - fx) * fy + px(rgba, W, y1, x1, c) * fx * fy;
          out[c * n + y * tw + x] = (v / 255 - MODEL.mean[c]) / MODEL.std[c];
        }
      }
    }
    return out;
  }
  // The network's scores (class-major: C planes of hw cells) -> one group per cell.
  function labelGrid(scores, C, hw, table) {
    const grid = new Uint8Array(hw);
    // Stryker disable next-line EqualityOperator: one more cell writes past the end of the typed array, which does nothing
    for (let p = 0; p < hw; p++) {
      let best = 0, bv = -Infinity;
      // Stryker disable next-line EqualityOperator: one more class reads past the scores, undefined never beats a number
      for (let c = 0; c < C; c++) { const v = scores[c * hw + p]; if (v > bv) { bv = v; best = c; } }
      grid[p] = table[best];
    }
    return grid;
  }
  // First row (in frame pixels) of each image column where RUN label cells in a row are not sky; the frame height when the column is all sky.
  function skylineTops(grid, gw, gh, W, H) {
    const tops = new Float32Array(W);
    // Stryker disable next-line EqualityOperator: one more column writes past the end of the typed array, which does nothing
    for (let x = 0; x < W; x++) {
      // Stryker disable next-line ArithmeticOperator: floor((x + 0.5) / W * gw) is at most gw - 1, so the clamp never bites
      const gx = Math.min(gw - 1, Math.floor((x + 0.5) / W * gw));
      let streak = 0, start = 0, found = -1;
      for (let gy = 0; gy < gh && found < 0; gy++) {
        if (grid[gy * gw + gx] === SKY) { streak = 0; continue; }
        if (!streak) start = gy;
        streak++;
        if (streak >= RUN) found = start;
      }
      tops[x] = found < 0 ? H : found * H / gh;
    }
    return P.median3(tops);
  }
  // What each image column shows just below its skyline: tops (frame pixels) and counts[x*3 + 0..2] = solid, foliage, other label cells in the band.
  function columnVotes(grid, gw, gh, W, H) {
    const tops = skylineTops(grid, gw, gh, W, H), counts = new Uint16Array(W * 3);
    // Stryker disable next-line EqualityOperator: one more column has no skyline, so nothing is counted for it
    for (let x = 0; x < W; x++) {
      const y0 = tops[x];
      if (y0 <= 1 || y0 >= H - 1) continue;
      // Stryker disable next-line ArithmeticOperator: floor((x + 0.5) / W * gw) is at most gw - 1, so the clamp never bites
      const gx = Math.min(gw - 1, Math.floor((x + 0.5) / W * gw));
      // Stryker disable next-line ArithmeticOperator: rows past the grid read undefined, which is never counted, so the upper clamp never changes a vote
      for (let gy = Math.floor(y0 / H * gh); gy <= Math.min(gh - 1, Math.floor((y0 + BAND * H) / H * gh)); gy++) {
        const k = grid[gy * gw + gx];
        if (k !== SKY) counts[x * 3 + k - 1]++;
      }
    }
    return { tops, counts };
  }
  // Votes [solid, foliage, other] for one direction -> { ty, conf, unsure } (ty 0 solid, 2 evergreen foliage), or null when there are too few votes.
  function decide(v) {
    const total = v[0] + v[1] + v[2];
    if (total < MIN_VOTES) return null;
    const conf = Math.max(v[0], v[1], v[2]) / total, foliage = v[1] > v[0] && v[1] >= v[2];
    return { ty: foliage && conf >= MIN_FOLIAGE_CONF ? EVERGREEN : 0, conf, unsure: conf < UNSURE_BELOW, best: foliage ? EVERGREEN : 0 };
  }

  // What the scanner page tells you about the camera AI. s = { enabled, phase: 'idle'|'loading'|'starting'|'ready'|'error', pct, error, ms }.
  function statusText(s) {
    if (!s.enabled) return 'Camera AI is off: obstruction types come from the simpler suggester and your tags.';
    if (s.phase === 'loading') {
      return 'Camera AI: downloading ' + Math.round(s.pct) + '% of ' + Math.round((MODEL.bytes + RUNTIME.bytes) / 1e6)
        + ' MB (once; you can start scanning meanwhile, the simpler suggester is used until it is ready).';
    }
    if (s.phase === 'starting') return 'Camera AI: starting…';
    if (s.phase === 'ready') return 'Camera AI: on' + (s.ms ? ' (about ' + s.ms + ' ms a frame)' : '') + '. It guesses what each obstruction is; tap a type to correct it.';
    if (s.phase === 'error') return 'Camera AI could not start (' + s.error + '). Using the simpler suggester instead.';
    return 'Camera AI: waiting to start.';
  }
  const hex = bytes => Array.from(new Uint8Array(bytes), b => (b < 16 ? '0' : '') + b.toString(16)).join('');
  // Is this file the model we expect? size and sha256 (hex) of the downloaded bytes.
  const modelOk = (size, sha) => size === MODEL.bytes && sha === MODEL.sha256;

  const api = {
    RUNTIME, statusText, hex, modelOk, SKY, SOLID, FOLIAGE, OTHER, EVERGREEN, NCLASS, GROUPS, MODEL, BAND, RUN, MIN_VOTES, MIN_FOLIAGE_CONF, UNSURE_BELOW, VOTE_CAP,
    lut, inputDims, frameTensor, labelGrid, skylineTops, columnVotes, decide,
  };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (isNode) module.exports = api; else root.SegType = api;
})(globalThis);   // globalThis is window in a browser
