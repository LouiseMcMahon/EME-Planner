/* Live skyline scanner: accumulates skyline elevations per azimuth bin from camera frames + known pose. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const O = isNode ? require('./orient.js') : root.Orient;
  const P = isNode ? require('./photo.js') : root.Photo;
  const T = isNode ? require('./tagger.js') : root.Tagger;
  const NF = 8;
  const CAP = 30;

  class SkylineScanner {
    constructor(bin = 5) {
      this.bin = bin; this.n = Math.round(360 / bin);
      this.reset();
    }
    reset() { this.cells = Array.from({ length: this.n }, () => ({ vals: [], lows: 0, fs: new Float32Array(NF), fn: 0, tag: null })); }

    // Per-column skyline rows for a frame (RGBA data)
    analyze(data, W, H, vmin) { return P.median3(P.skylineRows(data, W, H, vmin)); }

    // frame: { ys, W, H, fpx, basis, offset, cf?, tag? }  offset = degrees added to sensor azimuth to get true azimuth.
    // cf = per-column image features (Tagger.columnFeatures); tag = obstruction type the user says they are pointing at (or null).
    addFrame(f) {
      const { ys, W, H, fpx, basis, offset, cf, tag } = f, cx = W / 2, cy = H / 2, n = this.n;
      const fsum = cf ? Array.from({ length: n }, () => null) : null, fcnt = new Int32Array(n);
      const exact = new Float32Array(n).fill(-1), low = new Float32Array(n).fill(-1);
      let needUp = 0, needDown = 0, used = 0;
      for (let x = 0; x < W; x++) {
        const y = ys[x];
        let r, clipped = false;
        if (y >= H - 1) {                           // sky all the way down: skyline is below the frame
          r = O.pixelRay(basis, x + 0.5, H, cx, cy, fpx);
          if (r.el > 0) { needDown++; continue; }   // obstruction unknown but could be anywhere below
        } else if (y <= 1) { clipped = true; needUp++; r = O.pixelRay(basis, x + 0.5, 0, cx, cy, fpx); }
        else r = O.pixelRay(basis, x + 0.5, y, cx, cy, fpx);
        const el = Math.max(0, r.el), b = Math.floor(O.norm360(r.az + offset) / this.bin) % n;
        if (clipped) low[b] = Math.max(low[b], el); else exact[b] = Math.max(exact[b], el);
        used++;
        if (cf && !clipped && cf[x * NF + 7] > 0) { const a = fsum[b] || (fsum[b] = new Float32Array(NF)); for (let j = 0; j < NF; j++) a[j] += cf[x * NF + j]; fcnt[b]++; }
      }
      for (let b = 0; b < n; b++) {
        const c = this.cells[b];
        if (exact[b] >= 0 && exact[b] >= low[b]) { c.vals.push(exact[b]); if (c.vals.length > CAP) c.vals.shift(); }
        else if (low[b] >= 0) c.lows = Math.max(c.lows, low[b]);
      }
      const touched = [];
      if (fsum) for (let b = 0; b < n; b++) {
        if (fcnt[b] < 3) continue;
        const c = this.cells[b], mean = Array.from(fsum[b], v => v / fcnt[b]);
        for (let j = 0; j < NF; j++) c.fs[j] += mean[j]; c.fn++;
        if (c.fn > 300) { for (let j = 0; j < NF; j++) c.fs[j] *= 0.5; c.fn *= 0.5; }
        if (tag !== undefined && tag !== null) c.tag = tag;
        touched.push({ b, f: mean });
      }
      return { needUp: needUp / W, needDown: needDown / W, used: used / W, touched };
    }

    // Record a deliberate measurement (e.g. user aimed at the top of an obstruction and tapped)
    markExact(az, el, widthDeg = 10) {
      for (let b = 0; b < this.n; b++) {
        const c = (b + 0.5) * this.bin, d = Math.abs(((c - az + 540) % 360) - 180);
        if (d <= widthDeg / 2 + this.bin / 2 - 0.01) { const cell = this.cells[b]; cell.vals = new Array(6).fill(Math.max(0, el)); cell.lows = 0; }
      }
    }

    value(i) {
      const c = this.cells[i], v = c.vals;
      let el = null, status = 'none';
      if (v.length) { const s = v.slice().sort((a, b) => a - b); el = s[Math.floor(s.length / 2)]; status = v.length >= 4 ? 'ok' : 'few'; }
      if (c.lows > 0 && (el === null || c.lows > el + 1)) { el = Math.max(el === null ? 0 : el, c.lows); status = 'up'; }
      return { el, status, n: v.length };
    }

    // Average feature vector seen so far in a bin (null until enough frames)
    meanFeat(i) { const c = this.cells[i]; if (c.fn < 3) return null; return Array.from(c.fs, v => v / c.fn); }
    // Manual tag wins; otherwise the model's suggestion if confident enough; null = no information
    typeFor(i, model) {
      const c = this.cells[i];
      if (c.tag !== null) return { ty: c.tag, source: 'tag', conf: 1 };
      const f = this.meanFeat(i); if (!f || !model) return null;
      const pr = model.predict(f); return { ty: T.decide(pr), source: 'auto', conf: pr.conf, best: pr.best };
    }
    // How sure we are of each saved type: 101 = you tagged it, 0..100 = the suggester's confidence in %, -1 = not assessed
    toConf(model, auto, existing) {
      return Array.from({ length: this.n }, (_, i) => {
        if (this.value(i).el === null) return existing ? (existing[i] == null ? -1 : existing[i]) : -1;
        const c = this.cells[i];
        if (c.tag !== null) return 101;
        if (!auto) return -1;
        const f = this.meanFeat(i); if (!f || !model) return -1;
        return Math.round(model.predict(f).conf * 100);
      });
    }
    // Type per bin for saving. Bins with no scan data keep `existing`; untagged bins use suggestions only if auto is true, else solid.
    toTypes(model, auto, existing) {
      return Array.from({ length: this.n }, (_, i) => {
        if (this.value(i).el === null) return existing ? (existing[i] || 0) : 0;
        const t = this.typeFor(i, auto ? model : null);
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
  if (isNode) module.exports = api; else root.Scanner = api;
})(typeof window !== 'undefined' ? window : globalThis);
