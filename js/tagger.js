/* Obstruction-type suggester. Runs entirely on the device: no model download, nothing uploaded.
 *
 * What it is: a small softmax classifier over 8 hand-designed image features measured in a band just below the
 * detected skyline (greenness, darkness, texture, sky showing through gaps, warm colour, skyline roughness,
 * skyline straightness, bias). It starts from hand-set PRIOR weights and then LEARNS from the user's own tags
 * by online gradient steps, so it adapts to the user's actual obstructions and camera.
 *
 * What it is not: a trained vision model. The priors have only been checked on synthetic images. Treat output
 * as a suggestion, always editable, and conservative: low-confidence bins stay "building / solid" (fully blocking).
 *
 * Classes: 0 building/solid, 1 deciduous foliage, 2 evergreen foliage.
 */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? require('./photo.js') : root.Photo;
  const NF = 8, NC = 3;
  const FEATURES = ['green', 'dark', 'texture', 'gaps', 'warm', 'rough', 'straight', 'bias'];
  const NAMES = ['Building / solid', 'Deciduous foliage', 'Evergreen foliage'];
  // rows: solid, deciduous, evergreen.   columns: FEATURES
  const PRIOR = [
    [-1.5, 0.2, -2.0, -3.0, 1.2, -3.0, 3.5, 0.6],
    [1.2, -1.0, 1.5, 3.0, -0.8, 2.5, -2.5, -0.3],
    [1.5, 2.2, -0.3, -2.0, -1.2, 1.0, -1.5, -0.4],
  ];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // One feature vector per image column (Float32Array W*NF). Columns whose skyline is at the frame edge get zeros (bias = 0 marks them invalid).
  function columnFeatures(data, W, H, ys, vmin) {
    const out = new Float32Array(W * NF), rh = Math.max(6, Math.round(H * 0.15));
    // Stryker disable next-line EqualityOperator: the extra column has no skyline value, so its row is NaN and it is skipped by the cnt check
    for (let x = 0; x < W; x++) {
      const y0 = Math.round(ys[x]);
      if (y0 <= 1 || y0 >= H - 3) continue;
      const s = belowSkyline(data, { W, x, y0, y1: Math.min(H - 1, y0 + rh), vmin });
      if (!s.cnt) continue;
      const o = x * NF;
      out[o] = s.green / s.cnt; out[o + 1] = 1 - s.lum / s.cnt / 255; out[o + 2] = clamp(s.tex / s.cnt * 8, 0, 1); out[o + 3] = s.gaps / s.cnt;
      out[o + 4] = s.warm / s.cnt; out[o + 5] = roughness(ys, x, W, H); out[o + 6] = straightness(ys, x, W, H); out[o + 7] = 1;
    }
    return out;
  }
  // Colour and texture sums over the pixels of column x from the skyline y0 down to y1 (exclusive).
  function belowSkyline(data, c) {
    const { W, x, y0, y1, vmin } = c, s = { green: 0, lum: 0, warm: 0, gaps: 0, tex: 0, cnt: 0 };
    for (let y = y0; y < y1; y++) {
      const i = (y * W + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2], l = 0.299 * r + 0.587 * g + 0.114 * b;
      s.green += clamp((g - Math.max(r, b)) / 40, 0, 1);
      s.warm += clamp((r - b) / 60, 0, 1);
      s.lum += l; if (P.isSky(r, g, b, vmin)) s.gaps++;
      const j = ((y + 1) * W + x) * 4; s.tex += Math.abs((0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]) - l) / 255;
      s.cnt++;
    }
    return s;
  }
  // How jagged the skyline is around column x (0 smooth .. 1 very jagged).
  function roughness(ys, x, W, H) {
    let rough = 0, rn = 0;
    for (let k = 1; k <= 6; k++) if (x - k >= 0 && x + k < W) { rough += Math.abs(ys[x + k] + ys[x - k] - 2 * ys[x]); rn++; }
    return rn ? clamp(rough / rn / H * 40, 0, 1) : 0;
  }
  // 1 when the skyline within 12 columns of x is a straight line (a roof edge or wall top), else 0.
  function straightness(ys, x, W, H) {
    const a = Math.max(0, x - 12), c = Math.min(W - 1, x + 12);
    if (c - a < 16) return 0;
    let dev = 0;
    // Stryker disable next-line EqualityOperator: at j = c the line passes through the end point, so the deviation there is 0
    for (let j = a; j <= c; j++) dev = Math.max(dev, Math.abs(ys[j] - (ys[a] + (ys[c] - ys[a]) * (j - a) / (c - a))));
    return dev < 0.006 * H ? 1 : 0;
  }

  class TagModel {
    constructor(json) {
      this.w = PRIOR.map(r => r.slice()); this.n = 0;
      if (json && Array.isArray(json.w) && json.w.length === NC && json.w.every(r => Array.isArray(r) && r.length === NF && r.every(v => Number.isFinite(v) && Math.abs(v) <= 50))) {
        this.w = json.w.map(r => r.slice()); this.n = Number.isFinite(json.n) ? json.n : 0;
      }
    }
    predict(f) {
      const z = this.w.map(r => { let s = 0; for (let j = 0; j < NF; j++) s += r[j] * f[j]; return s; });
      const m = Math.max(...z), e = z.map(v => Math.exp(v - m)), t = e[0] + e[1] + e[2], p = e.map(v => v / t);
      let best = 0;
      // Stryker disable next-line EqualityOperator: p[NC] is undefined and never greater
      for (let c = 1; c < NC; c++) if (p[c] > p[best]) best = c;
      return { p, best, conf: p[best] };
    }
    // one online gradient step toward `label`, with a small pull back to the priors so a few bad tags cannot wreck it
    learn(f, label, lr) {
      lr = lr == null ? 0.15 : lr;
      const { p } = this.predict(f);
      for (let c = 0; c < NC; c++) {
        const g = (c === label ? 1 : 0) - p[c];
        for (let j = 0; j < NF; j++) this.w[c][j] = clamp(this.w[c][j] + lr * g * f[j] - 0.002 * (this.w[c][j] - PRIOR[c][j]), -20, 20);
      }
      this.n++;
    }
    reset() { this.w = PRIOR.map(r => r.slice()); this.n = 0; }
    toJSON() { return { w: this.w.map(r => r.map(v => Math.round(v * 1000) / 1000)), n: this.n }; }
  }

  // A foliage suggestion needs more confidence than "solid": wrongly calling a building foliage would make results too optimistic.
  const MIN_CONF = [0.5, 0.6, 0.6];
  function decide(pred) { return pred.conf >= MIN_CONF[pred.best] ? pred.best : 0; }

  const api = { NF, NC, FEATURES, NAMES, PRIOR, MIN_CONF, columnFeatures, TagModel, decide };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (isNode) module.exports = api; else root.Tagger = api;
})(globalThis);   // globalThis is window in a browser
