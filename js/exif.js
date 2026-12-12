/* Minimal EXIF reader (JPEG): GPS position and compass heading. Pure, no dependencies. */
(function (root) {
  'use strict';

  function readExif(buf) {
    const v = new DataView(buf);
    if (v.byteLength < 12 || v.getUint16(0) !== 0xFFD8) return null;
    let p = 2;
    while (p + 4 < v.byteLength) {
      if (v.getUint8(p) !== 0xFF) return null;
      const marker = v.getUint8(p + 1), len = v.getUint16(p + 2);
      if (marker === 0xE1 && v.getUint32(p + 4) === 0x45786966) return parseTiff(v, p + 10);
      if (marker === 0xDA) return null;               // start of scan, no EXIF found
      p += 2 + len;
    }
    return null;
  }

  function parseTiff(v, t) {
    const le = v.getUint16(t) === 0x4949;
    const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
    const sizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 };
    function ifd(off) {
      const out = {}, n = u16(t + off);
      for (let i = 0; i < n; i++) {
        const e = t + off + 2 + i * 12, tag = u16(e), type = u16(e + 2), cnt = u32(e + 4);
        const size = (sizes[type] || 1) * cnt, vo = size <= 4 ? e + 8 : t + u32(e + 8);
        let val;
        if (type === 2) { let s = ''; for (let k = 0; k < cnt - 1; k++) s += String.fromCharCode(v.getUint8(vo + k)); val = s; }
        else if (type === 5) { val = []; for (let k = 0; k < cnt; k++) val.push(u32(vo + k * 8) / (u32(vo + k * 8 + 4) || 1)); }
        else if (type === 3) { val = []; for (let k = 0; k < cnt; k++) val.push(u16(vo + k * 2)); }
        else if (type === 4) { val = []; for (let k = 0; k < cnt; k++) val.push(u32(vo + k * 4)); }
        else val = null;
        out[tag] = val;
      }
      return out;
    }
    const main = ifd(u32(t + 4));
    const res = { lat: null, lon: null, heading: null, headingRef: null, focal35: null, width: null, height: null };
    if (main[0x8769]) {
      const ex = ifd(main[0x8769][0]);
      if (ex[0xA405]) res.focal35 = ex[0xA405][0];
      if (ex[0xA002]) res.width = ex[0xA002][0];
      if (ex[0xA003]) res.height = ex[0xA003][0];
    }
    if (main[0x8825]) {
      const g = ifd(main[0x8825][0]);
      const dms = a => a[0] + a[1] / 60 + a[2] / 3600;
      if (g[2] && g[4]) {
        res.lat = dms(g[2]) * (g[1] === 'S' ? -1 : 1);
        res.lon = dms(g[4]) * (g[3] === 'W' ? -1 : 1);
      }
      if (g[17]) { res.heading = g[17][0]; res.headingRef = g[16] || null; } // T = true north, M = magnetic
    }
    return res;
  }

  const api = { readExif };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Exif = api;
})(typeof window !== 'undefined' ? window : globalThis);
