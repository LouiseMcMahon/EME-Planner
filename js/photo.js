/* Skyline extraction from a panorama. Pure functions over RGBA pixel data. */
(function (root) {
  'use strict';

  // Sky = bright and either blue-dominant or colourless (overcast / white cloud).
  function isSky(r, g, b, vmin) {
    const v = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (v < vmin) return false;
    const sat = (v - mn) / v;
    if (sat < 0.16) return true;                 // white / grey cloud
    return b >= r && b >= g - 12;                // blue sky
  }

  // For each pixel column, the y of the first sustained run of non-sky pixels (top-down).
  function skylineRows(data, W, H, vmin) {
    const run = Math.max(4, Math.round(H * 0.012));
    const ys = new Float32Array(W);
    // Stryker disable next-line EqualityOperator: a write one past the end of a typed array does nothing
    for (let x = 0; x < W; x++) {
      let streak = 0, start = H;
      let found = H;
      for (let y = 0; y < H; y++) {
        const i = (y * W + x) * 4;
        if (isSky(data[i], data[i + 1], data[i + 2], vmin)) { streak = 0; start = H; }
        else { if (streak === 0) start = y; streak++; if (streak >= run) { found = start; break; } }
      }
      ys[x] = found;
    }
    return ys;
  }

  // 3-point median to knock out single-column noise (wires, birds, speckle)
  function median3(a) {
    const o = new Float32Array(a.length);
    // Stryker disable next-line EqualityOperator: a write one past the end of a typed array does nothing
    for (let i = 0; i < a.length; i++) {
      const p = a[Math.max(0, i - 1)], q = a[i], r = a[Math.min(a.length - 1, i + 1)];
      o[i] = Math.max(Math.min(p, q), Math.min(Math.max(p, q), r));
    }
    return o;
  }

  const api = { isSky, skylineRows, median3 };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Photo = api;
})(globalThis);   // globalThis is window in a browser
