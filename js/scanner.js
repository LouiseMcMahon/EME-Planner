/* Live skyline scanner: accumulates skyline elevations per azimuth bin from camera frames + known pose. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const isNode = typeof module !== 'undefined' && module.exports;
  const O = isNode ? require('./orient.js') : root.Orient;
  const P = isNode ? require('./photo.js') : root.Photo;
  const T = isNode ? require('./tagger.js') : root.Tagger;
  const G = isNode ? require('./segtype.js') : root.SegType;
  const NF = 8;
  const CAP = 30;

  // What column x of the frame shows: { down: true } when it is sky all the way to the bottom and above the horizon (the obstruction is unknown),
  // otherwise the ray to the skyline and whether the skyline was cut off by the top of the picture.
  function columnRay(fr, x) {
    const y = fr.ys[x], { basis, H, cx, cy, fpx } = fr;
    // Stryker disable next-line EqualityOperator: the bottom edge of a frame is never exactly level with the horizon
    if (y >= H - 1) { const r = O.pixelRay(basis, x + 0.5, H, cx, cy, fpx); return r.el > 0 ? { down: true } : { r, clipped: false }; }   // sky all the way down
    if (y <= 1) return { r: O.pixelRay(basis, x + 0.5, 0, cx, cy, fpx), clipped: true };
    return { r: O.pixelRay(basis, x + 0.5, y, cx, cy, fpx), clipped: false };
  }
  function addFeatures(acc, b, cf, x) {
    const a = acc.fsum[b] || (acc.fsum[b] = new Float32Array(NF));
    // Stryker disable next-line EqualityOperator: a write one past the end of a typed array does nothing
    for (let j = 0; j < NF; j++) a[j] += cf[x * NF + j];
    acc.fcnt[b]++;
  }
  class SkylineScanner {
    constructor(bin = 5) {
      this.bin = bin; this.n = Math.round(360 / bin);
      this.reset();
    }
    reset() { this.cells = Array.from({ length: this.n }, () => ({ vals: [], lows: 0, fs: new Float32Array(NF), fn: 0, tag: null, sv: [0, 0, 0] })); }

    // Per-column skyline rows for a frame (RGBA data)
    analyze(data, W, H, vmin) { return P.median3(P.skylineRows(data, W, H, vmin)); }

    // frame: { ys, W, H, fpx, basis, offset, cf?, tag? }  offset = degrees added to sensor azimuth to get true azimuth.
    // cf = per-column image features (Tagger.columnFeatures); tag = obstruction type the user says they are pointing at (or null).
    addFrame(f) {
      const acc = this.scanColumns(f);
      this.commitHeights(acc);
      const touched = this.commitFeatures(acc, f.tag);
      return { needUp: acc.needUp / f.W, needDown: acc.needDown / f.W, used: acc.used / f.W, touched };
    }
    // Walk the frame's columns: the highest exact skyline and the highest clipped (cut off by the top of the picture) elevation per bin,
    // how much of the frame needs tilting up or down, and the summed image features per bin.
    scanColumns(f) {
      const { W, cf } = f, n = this.n, fr = { ys: f.ys, W, H: f.H, fpx: f.fpx, basis: f.basis, cx: W / 2, cy: f.H / 2 };
      const acc = { exact: new Float32Array(n).fill(-1), low: new Float32Array(n).fill(-1), needUp: 0, needDown: 0, used: 0,
        fsum: cf ? [] : null, fcnt: new Int32Array(n) };
      for (let x = 0; x < W; x++) {
        const col = columnRay(fr, x);
        if (col.down) { acc.needDown++; continue; }          // obstruction unknown but could be anywhere below
        if (col.clipped) acc.needUp++;
        const el = Math.max(0, col.r.el), b = Math.floor(O.norm360(col.r.az + f.offset) / this.bin) % n, side = col.clipped ? acc.low : acc.exact;
        side[b] = Math.max(side[b], el);
        acc.used++;
        if (cf && !col.clipped && cf[x * NF + 7] > 0) addFeatures(acc, b, cf, x);
      }
      return acc;
    }
    // Fold one frame's per-bin heights into the cells: exact readings are kept (last CAP), clipped ones only raise the "needs tilting up" floor.
    commitHeights(acc) {
      for (let b = 0; b < this.n; b++) {
        const c = this.cells[b];
        if (acc.exact[b] >= 0 && acc.exact[b] >= acc.low[b]) { c.vals.push(acc.exact[b]); if (c.vals.length > CAP) c.vals.shift(); }
        else c.lows = Math.max(c.lows, acc.low[b]);
      }
    }
    // Fold the frame's image features into the bins seen in at least 3 columns, and note the tag you said applies; returns the bins touched.
    commitFeatures(acc, tag) {
      const touched = [];
      for (let b = 0; b < this.n; b++) {
        if (acc.fcnt[b] < 3) continue;
        const c = this.cells[b], mean = Array.from(acc.fsum[b], v => v / acc.fcnt[b]);
        // Stryker disable next-line EqualityOperator: a write one past the end of a typed array does nothing
        for (let j = 0; j < NF; j++) c.fs[j] += mean[j];
        c.fn++;
        // Stryker disable next-line EqualityOperator: a write one past the end of a typed array does nothing
        if (c.fn > 300) { for (let j = 0; j < NF; j++) c.fs[j] *= 0.5; c.fn *= 0.5; }
        if (tag !== undefined && tag !== null) c.tag = tag;
        touched.push({ b, f: mean });
      }
      return touched;
    }

    // Add a frame's camera AI votes (f.sv = SegType.columnVotes counts, 3 per column, for the same picture as f.ys/basis) to the bins the columns point at.
    // Separate from addFrame because the network answers a moment after the frame. Totals are halved past G.VOTE_CAP so new frames can still change an old opinion.
    addVotes(f) {
      const n = this.n, votes = new Float32Array(n * 3), fr = { ys: f.ys, W: f.W, H: f.H, fpx: f.fpx, basis: f.basis, cx: f.W / 2, cy: f.H / 2 };
      // Stryker disable next-line EqualityOperator: one more column has no height, its ray is NaN and writes nothing
      for (let x = 0; x < f.W; x++) {
        const col = columnRay(fr, x);
        if (col.down || col.clipped) continue;
        const b = Math.floor(O.norm360(col.r.az + f.offset) / this.bin) % n;
        for (let k = 0; k < 3; k++) votes[b * 3 + k] += f.sv[x * 3 + k];
      }
      for (let b = 0; b < n; b++) {
        const sv = this.cells[b].sv;
        for (let k = 0; k < 3; k++) sv[k] += votes[b * 3 + k];
        if (sv[0] + sv[1] + sv[2] > G.VOTE_CAP) for (let k = 0; k < 3; k++) sv[k] *= 0.5;
      }
    }

    // Record a deliberate measurement (e.g. user aimed at the top of an obstruction and tapped)
    markExact(az, el, widthDeg = 10) {
      for (let b = 0; b < this.n; b++) {
        const c = (b + 0.5) * this.bin, d = Math.abs(((c - az + 540) % 360) - 180);
        // Stryker disable next-line EqualityOperator: d comes from a subtraction coarser than the limit's last digits, so the two are never equal
        if (d <= widthDeg / 2 + this.bin / 2 - 0.01) { const cell = this.cells[b]; cell.vals = new Array(6).fill(Math.max(0, el)); cell.lows = 0; }
      }
    }

    value(i) {
      const c = this.cells[i], v = c.vals;
      let el = null, status = 'none';
      if (v.length) { const s = v.slice().sort((a, b) => a - b); el = s[Math.floor(s.length / 2)]; status = v.length >= 4 ? 'ok' : 'few'; }
      if (c.lows > 0 && (el === null || c.lows > el + 1)) { el = c.lows; status = 'up'; }
      return { el, status, n: v.length };
    }

    // Average feature vector seen so far in a bin (null until enough frames)
    meanFeat(i) { const c = this.cells[i]; if (c.fn < 3) return null; return Array.from(c.fs, v => v / c.fn); }
    // Your tag wins; then the camera AI's votes (if it has seen enough); then the suggester (a classic model); null = no information.
    // auto = false leaves out both guesses. source: 'tag', 'seg' or 'auto'. unsure = the guess is below the confidence the readout trusts.
    typeFor(i, model, auto = true) {
      const c = this.cells[i];
      if (c.tag !== null) return { ty: c.tag, source: 'tag', conf: 1 };
      if (!auto) return null;
      const d = G.decide(c.sv);
      if (d) return { ty: d.ty, source: 'seg', conf: d.conf, best: d.best, unsure: d.unsure };
      const f = this.meanFeat(i); if (!f || !model) return null;
      const pr = model.predict(f); return { ty: T.decide(pr), source: 'auto', conf: pr.conf, best: pr.best };
    }
    // How sure we are of each saved type: 101 = you tagged it, 0..100 = the guess's confidence in %, -1 = not assessed
    toConf(model, auto, existing) {
      return Array.from({ length: this.n }, (_, i) => {
        if (this.value(i).el === null) return existing ? (existing[i] == null ? -1 : existing[i]) : -1;
        const t = this.typeFor(i, model, auto);
        return t ? (t.source === 'tag' ? 101 : Math.round(t.conf * 100)) : -1;
      });
    }
    // Type per bin for saving. Bins with no scan data keep `existing`; untagged bins use suggestions only if auto is true, else solid.
    toTypes(model, auto, existing) {
      return Array.from({ length: this.n }, (_, i) => {
        if (this.value(i).el === null) return existing ? (existing[i] || 0) : 0;
        const t = this.typeFor(i, model, auto);
        return t ? t.ty : 0;
      });
    }

    // Merge into an existing elevation array: bins with data overwrite, others are kept
    toHorizon(existing) {
      return Array.from({ length: this.n }, (_, i) => {
        const v = this.value(i);
        return v.el === null ? (existing ? existing[i] : 0) : Math.round(v.el * 2) / 2;
      });
    }
    coverage() {
      let ok = 0, any = 0, up = 0;
      for (let i = 0; i < this.n; i++) { const s = this.value(i).status; if (s !== 'none') any++; if (s === 'ok') ok++; if (s === 'up') up++; }
      return { ok: ok / this.n, any: any / this.n, up };
    }
  }

  const api = { SkylineScanner };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (isNode) module.exports = api; else root.Scanner = api;
})(globalThis);   // globalThis is window in a browser
