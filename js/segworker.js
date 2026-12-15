/* Web Worker for the camera AI (see js/segtype.js for what the answers mean). Runs the network off the page so the camera view never freezes.
 * Messages in:  { type: 'init', model: ArrayBuffer, threads }   { type: 'frame', id, data (RGBA), W, H }
 * Messages out: { type: 'ready', ms }   { type: 'votes', id, counts (Uint16Array, 3 per column), ms }   { type: 'error', message }
 * Everything is computed on this device; nothing is sent anywhere. */
'use strict';
/* global ort, SegType, importScripts */
importScripts('photo.js', 'segtype.js', 'vendor/ort/ort.wasm.min.js');      // segtype.js uses the global Photo (median3): load photo.js first
let session = null;
const table = SegType.lut();

async function init(m) {
  const base = self.location.href.replace(/[^/]*$/, '') + 'vendor/ort/';
  ort.env.wasm.wasmPaths = { mjs: base + 'ort-wasm-simd-threaded.module.js', wasm: base + 'ort-wasm-simd-threaded.wasm' };
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, m.threads || 2)) : 1;     // threads need cross-origin isolation
  ort.env.wasm.proxy = false;
  const t0 = performance.now();
  session = await ort.InferenceSession.create(new Uint8Array(m.model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  self.postMessage({ type: 'ready', ms: Math.round(performance.now() - t0), threads: ort.env.wasm.numThreads });
}

async function frame(m) {
  const t0 = performance.now(), { w, h } = SegType.inputDims(m.W, m.H);
  const input = new ort.Tensor('float32', SegType.frameTensor(m.data, m.W, m.H, w, h), [1, 3, h, w]);
  const out = await session.run({ [session.inputNames[0]]: input }), lg = out[session.outputNames[0]];
  const [, C, gh, gw] = lg.dims, grid = SegType.labelGrid(lg.data, C, gh * gw, table);
  const v = SegType.columnVotes(grid, gw, gh, m.W, m.H);
  self.postMessage({ type: 'votes', id: m.id, counts: v.counts, ms: Math.round(performance.now() - t0) }, [v.counts.buffer]);
}

self.onmessage = e => {
  const m = e.data, run = m.type === 'init' ? init : frame;
  run(m).catch(err => self.postMessage({ type: 'error', message: String((err && err.message) || err) }));
};
