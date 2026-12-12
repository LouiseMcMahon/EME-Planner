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
    for (let i = 0; i < a.length; i++) {
      const p = a[Math.max(0, i - 1)], q = a[i], r = a[Math.min(a.length - 1, i + 1)];
      o[i] = Math.max(Math.min(p, q), Math.min(Math.max(p, q), r));
    }
    return o;
  }

  // Convert skyline rows to elevation (deg) per column.
  // pxPerDeg comes from the horizontal span; horizonPx is the y of the true horizon.
  function columnElevations(ys, W, spanDeg, horizonPx) {
    const ppd = W / spanDeg, el = new Float32Array(ys.length);
    for (let x = 0; x < ys.length; x++) el[x] = Math.max(0, Math.min(90, (horizonPx - ys[x]) / ppd));
    return el;
  }

  // Reduce to azimuth bins: the highest obstruction seen anywhere in the bin.
  // Returns {el: [..], covered: [bool..]} of length 360/bin
  function toBins(colEl, spanDeg, leftAz, bin) {
    const n = Math.round(360 / bin), el = new Array(n).fill(0), covered = new Array(n).fill(false);
    const W = colEl.length;
    for (let x = 0; x < W; x++) {
      const az = (((leftAz + (x + 0.5) / W * spanDeg) % 360) + 360) % 360;
      const b = Math.floor(az / bin) % n;
      covered[b] = true;
      if (colEl[x] > el[b]) el[b] = colEl[x];
    }
    return { el: el.map(v => Math.round(v * 2) / 2), covered };
  }

  const api = { isSky, skylineRows, median3, columnElevations, toBins };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Photo = api;
})(typeof window !== 'undefined' ? window : globalThis);
