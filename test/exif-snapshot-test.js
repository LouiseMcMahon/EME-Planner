// Exact results of js/exif.js on JPEG files built in the test (both byte orders, every value type, damaged files), compared with stored snapshots
// (see test/snap.js). Run: node test/exif-snapshot-test.js
const { readExif } = require('../js/exif.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);

const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4 };
// An entry: { tag, type, vals } (vals: string for ASCII, numbers, or [num, den] pairs for rationals), or { tag, ptr: 'gps' } pointing at another IFD.
const writers = le => ({
  w16: (a, p, v) => { a[p] = le ? v & 255 : v >> 8; a[p + 1] = le ? v >> 8 : v & 255; },
  w32: (a, p, v) => { for (let k = 0; k < 4; k++) a[le ? p + k : p + 3 - k] = (v >>> (8 * k)) & 255; } });
// the bytes of one value of an entry, as `sz` bytes
function oneValue(e, v, sz, w) {
  const a = [];
  if (e.type === 5) { w.w32(a, 0, v[0]); w.w32(a, 4, v[1]); } else if (sz === 1) a[0] = v; else if (sz === 2) w.w16(a, 0, v); else w.w32(a, 0, v);
  return Array.from({ length: sz }, (_, k) => a[k] || 0);
}
function entryBytes(e, w) {
  if (e.type === 2) return { cnt: e.vals.length + 1, bytes: [...[...e.vals].map(ch => ch.charCodeAt(0)), 0] };
  const sz = SIZE[e.type] || 1;
  return { cnt: e.vals.length, bytes: [].concat(...e.vals.map(v => oneValue(e, v, sz, w))) };
}
function tiff(le, ifds, opts) {
  const o = opts || {}, out = [], w = writers(le), { w16, w32 } = w;
  const names = Object.keys(ifds), starts = {}; let pos = 8;
  for (const n of names) { starts[n] = pos; pos += 2 + 12 * ifds[n].length + 4; }
  let data = pos;
  out[0] = le ? 0x49 : 0x4D; out[1] = out[0]; w16(out, 2, 42); w32(out, 4, o.ifd0 === undefined ? starts[names[0]] : o.ifd0);
  for (const n of names) {
    const base = starts[n]; w16(out, base, ifds[n].length);
    ifds[n].forEach((e, i) => {
      const p = base + 2 + 12 * i; w16(out, p, e.tag);
      if (e.ptr) { w16(out, p + 2, 4); w32(out, p + 4, 1); w32(out, p + 8, starts[e.ptr]); return; }
      const { bytes, cnt } = entryBytes(e, w);
      w16(out, p + 2, e.type); w32(out, p + 4, e.cnt === undefined ? cnt : e.cnt);
      if (bytes.length <= 4 && !e.forceOffset) { for (let k = 0; k < 4; k++) out[p + 8 + k] = bytes[k] || 0; }
      else { w32(out, p + 8, data); for (let k = 0; k < bytes.length; k++) out[data + k] = bytes[k]; data += bytes.length + (bytes.length % 2); }
    });
  }
  for (let k = 0; k < out.length; k++) if (out[k] === undefined) out[k] = 0;
  return out;
}
const seg = (marker, payload) => [0xFF, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload];
const exifSeg = t => seg(0xE1, [0x45, 0x78, 0x69, 0x66, 0, 0, ...t]);
const jpeg = (...segs) => new Uint8Array([0xFF, 0xD8, ...[].concat(...segs), 0xFF, 0xD9]).buffer;
const read = buf => { try { return readExif(buf); } catch (e) { return 'throws ' + e.name; } };
const R = (a, b) => [a, b];
const or = (v, d) => v || d, dflt = (v, d) => v === undefined ? d : v;
const full = (le, o) => { const p = o || {};
  return tiff(le, { main: [{ tag: 0x8769, ptr: 'exif' }, { tag: 0x8825, ptr: 'gps' }],
    exif: [{ tag: 0xA405, type: 3, vals: [dflt(p.focal, 26)] }, { tag: 0xA002, type: 4, vals: [or(p.w, 4032)] }, { tag: 0xA003, type: 3, vals: [or(p.h, 3024)] }],
    gps: [{ tag: 1, type: 2, vals: or(p.latRef, 'N') }, { tag: 2, type: 5, vals: or(p.lat, [R(51, 1), R(30, 1), R(1800, 100)]) }, { tag: 3, type: 2, vals: or(p.lonRef, 'W') }, { tag: 4, type: 5, vals: or(p.lon, [R(0, 1), R(42, 1), R(3000, 100)]) },
      { tag: 16, type: 2, vals: dflt(p.hRef, 'T') }, { tag: 17, type: 5, vals: or(p.head, [R(1234, 10)]) }].filter(e => !or(p.skip, []).includes(e.tag)) }); };
snap('little and big endian', [true, false].map(le => read(jpeg(exifSeg(full(le))))));
snap('hemispheres', [['N', 'E'], ['S', 'E'], ['N', 'W'], ['S', 'W'], ['n', 'e'], ['', ''], ['X', 'Y']].map(([a, b]) => read(jpeg(exifSeg(full(true, { latRef: a, lonRef: b }))))));
snap('headings', [['T', [R(90, 1)]], ['M', [R(359, 1)]], ['', [R(0, 1)]], [undefined, [R(123456, 1000)]], ['T', [R(5, 0)]], ['T', [R(0, 0)]], ['M', [R(7, 2)]]].map(([h, v]) => read(jpeg(exifSeg(full(true, { hRef: h, head: v }))))));
snap('missing pieces', [[1], [2], [3], [4], [16], [17], [1, 2, 3, 4], [16, 17], [2, 4], [1, 3], [1, 2], [3, 4]].map(skip => read(jpeg(exifSeg(full(true, { skip }))))));
snap('exif fields', [{ focal: 0 }, { focal: 35 }, { w: 1, h: 1 }, { w: 65536, h: 70000 }, { focal: 100 }].map(o => read(jpeg(exifSeg(full(false, o))))));
snap('coordinates', [[[R(0, 1), R(0, 1), R(0, 1)], [R(0, 1), R(0, 1), R(0, 1)]], [[R(90, 1), R(0, 1), R(0, 1)], [R(180, 1), R(0, 1), R(0, 1)]], [[R(1, 1), R(30, 1), R(30, 1)], [R(10, 1), R(15, 1), R(45, 1)]], [[R(51, 1), R(30, 1), R(1, 3)], [R(0, 1), R(0, 1), R(7, 0)]], [[R(51, 1)], [R(0, 1)]]].map(([lat, lon]) => read(jpeg(exifSeg(full(true, { lat, lon }))))));
// only the position, only the heading, neither
const gpsOnly = (le, gps) => tiff(le, { main: [{ tag: 0x8825, ptr: 'gps' }], gps });
const exifOnly = (le, ex) => tiff(le, { main: [{ tag: 0x8769, ptr: 'exif' }], exif: ex });
snap('single groups', [read(jpeg(exifSeg(gpsOnly(true, [{ tag: 17, type: 5, vals: [R(10, 1)] }])))), read(jpeg(exifSeg(gpsOnly(true, [{ tag: 2, type: 5, vals: [R(1, 1), R(2, 1), R(3, 1)] }, { tag: 4, type: 5, vals: [R(4, 1), R(5, 1), R(6, 1)] }])))),
  read(jpeg(exifSeg(exifOnly(true, [{ tag: 0xA405, type: 3, vals: [50] }])))), read(jpeg(exifSeg(tiff(true, { main: [{ tag: 0x0100, type: 3, vals: [1] }] }))))]);
// value types: every width, inline or by offset, odd sizes
const typed = (type, vals, extra) => read(jpeg(exifSeg(tiff(true, { main: [{ tag: 0x8769, ptr: 'exif' }], exif: [Object.assign({ tag: 0xA405, type, vals }, extra)] }))));
snap('value types', [typed(1, [7, 8]), typed(2, 'ab'), typed(2, 'abcdef'), typed(3, [10, 20]), typed(3, [10, 20, 30]), typed(4, [100000]), typed(4, [100000, 2]), typed(5, [R(7, 2)]), typed(7, [9, 8, 7]), typed(9, [1]), typed(3, [65535]), typed(4, [4294967295]), typed(3, [6], { forceOffset: true }), typed(5, [R(1, 3), R(2, 3)])]);
snap('value types in the width field', [1, 2, 3, 4, 5, 7, 9].map(type => read(jpeg(exifSeg(tiff(false, { main: [{ tag: 0x8769, ptr: 'exif' }], exif: [{ tag: 0xA002, type, vals: type === 2 ? 'xyz' : type === 5 ? [R(12, 4)] : [3, 4] }] }))))));
// layout of the file
const t1 = full(true);
snap('segments before the EXIF block', [read(jpeg(seg(0xE0, [74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), exifSeg(t1))), read(jpeg(seg(0xE1, [104, 116, 116, 112, 0, 1, 2, 3]), exifSeg(t1))), read(jpeg(seg(0xE2, [1, 2, 3, 4, 5]), seg(0xDB, [1, 2]), exifSeg(t1))),
  read(jpeg(seg(0xDA, [1, 2, 3]), exifSeg(t1))), read(jpeg(seg(0xFE, []), exifSeg(t1))), read(jpeg(exifSeg(t1), exifSeg(full(true, { focal: 99 })))), read(jpeg(seg(0xE1, [0x45, 0x78, 0x69, 0x67, 0, 0, ...t1]))), read(jpeg(seg(0xE1, [0x45, 0x78, 0x69, 0x66, 0, 0])))]);
// a signature in a segment that is not APP1, a stray byte, a short file that still looks like a segment, a segment header at the very end
const t2 = full(true, { focal: 77 }), exifBytes = [0x45, 0x78, 0x69, 0x66, 0, 0];
snap('odd layouts', [read(jpeg(seg(0xE2, [...exifBytes, ...t2]), exifSeg(t1))), read(new Uint8Array([0xFF, 0xD8, 0x00, 0xE1, 0, 12, ...exifBytes, ...t1]).buffer), read(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE1, 0, 8, 0x45, 0x78, 0x69, 0x66, 0]).buffer),
  read(new Uint8Array([0xFF, 0xD8, ...seg(0xE0, [0, 0, 0, 0, 0, 0, 0, 0]), 0xFF, 0xE1, 0, 2]).buffer), read(new Uint8Array([0xFF, 0xD8, ...seg(0xE0, [0, 0, 0, 0, 0, 0]), 0xFF, 0xE1, 0, 2]).buffer), read(new Uint8Array([0x00, 0x00, ...exifSeg(t1).slice(0), 0xFF, 0xD9]).buffer), read(new Uint8Array([0xFF, 0xD8, ...seg(0xE0, [0, 0, 0, 0, 0, 0, 0]), 0xFF, 0xE1, 0, 2]).buffer)]);
snap('longer reference strings and lists', [['TRUE', [R(1, 1)]], ['MAGNETIC', [R(2, 1)]], ['AB', [R(3, 1)]]].map(([h, v]) => read(jpeg(exifSeg(full(true, { hRef: h, head: v }))))));
const gpsT = (type, lat, lon) => read(jpeg(exifSeg(tiff(true, { main: [{ tag: 0x8825, ptr: 'gps' }], gps: [{ tag: 2, type, vals: lat }, { tag: 4, type, vals: lon }] }))));
snap('degree lists as whole numbers', [gpsT(3, [10, 30, 36], [1, 2, 3]), gpsT(4, [10, 30, 36], [100000, 2, 7200]), gpsT(1, [10, 30, 36], [1, 2, 3]), gpsT(4, [1, 2], [3, 4])]);
// damaged files
const ok = new Uint8Array(jpeg(exifSeg(t1))), cut = n => ok.slice(0, n).buffer;
snap('damaged files', [new ArrayBuffer(0), new ArrayBuffer(11), new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9, 0, 0, 0, 0, 0, 0, 0, 0]).buffer, new Uint8Array(12).buffer, new Uint8Array([0xFF, 0xD8, 0x00, 0xE1, 0, 0, 0, 0, 0, 0, 0, 0]).buffer, new Uint8Array([0xD8, 0xFF, 0xFF, 0xE1, 0, 0, 0, 0, 0, 0, 0, 0]).buffer,
  new Uint8Array([0xFF, 0xD8, 0xFF, 0xDA, 0, 4, 0, 0]).buffer, new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 2, 0xFF, 0xE0, 0, 2, 0, 0, 0, 0]).buffer, ...[12, 13, 14, 20, 40, 60, 100, 150, 200].map(cut), ok.buffer, jpeg().slice(0), new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]).buffer].map(read));
snap('bad directory offsets', [tiff(true, { main: [{ tag: 0x8769, ptr: 'exif' }], exif: [{ tag: 0xA405, type: 3, vals: [9] }] }, { ifd0: 0 }), tiff(true, { main: [{ tag: 0x8769, ptr: 'exif' }], exif: [{ tag: 0xA405, type: 3, vals: [9] }] }, { ifd0: 4000 }), tiff(true, { main: [{ tag: 0x8769, ptr: 'exif' }], exif: [{ tag: 0xA405, type: 3, vals: [9] }] }, { ifd0: 8 })].map(t => read(jpeg(exifSeg(t)))));
snap('counts that run past the data', [{ cnt: 100 }, { cnt: 3 }, { cnt: 0 }].map(e => typed(3, [7], Object.assign({ forceOffset: true }, e))));
snap('rational with zero denominator', [typed(5, [R(10, 0)]), typed(5, [R(10, 5)]), typed(5, [R(0, 0)]), typed(5, [R(1, 1), R(5, 0)])]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All EXIF snapshot tests passed');
