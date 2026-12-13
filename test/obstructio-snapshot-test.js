// Exact results of js/obstructio.js (import, export, panorama and saved-profile wording), compared with stored snapshots (see test/snap.js).
// Run: node test/obstructio-snapshot-test.js
const IO = require('../js/obstructio.js'), H = require('../js/horizon.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const O = (...o) => Object.assign({}, ...o);
const tryit = f => { try { return f(); } catch (e) { return 'throws ' + e.name + ': ' + (e instanceof SyntaxError ? '(json)' : e.message); } };
const imp = (txt, bin) => tryit(() => IO.parseImport(txt, bin === undefined ? 5 : bin, H.horizonFromPoints));
const arr = (n, v) => new Array(n).fill(v);

// ---- import: JSON ----
const j = o => JSON.stringify(o);
snap('import json', [imp(j({ bin: 5, el: arr(72, 3) })), imp(j({ el: arr(72, 3) })), imp(j({ bin: 10, el: arr(36, 90), ty: arr(36, 2) })), imp(j({ bin: 5, el: arr(72, 3), ty: arr(72, 3) })), imp(j({ bin: 5, el: arr(72, 3), ty: arr(71, 1) })), imp(j({ bin: 5, el: arr(72, 3), ty: arr(72, 0) })),
  imp(j({ bin: 5, el: arr(72, 3), ty: arr(72, 1) })), imp(j({ bin: 5, el: arr(72, 3), ty: [...arr(71, 1), 2] })), imp(j({ bin: 5, el: arr(72, 3), ty: 'x' })), imp(j({ bin: 5, el: arr(72, '4') })), imp(j({ bin: 5, el: arr(72, -1) })), imp(j({ bin: 5, el: arr(72, 91) })), imp(j({ bin: 5, el: [...arr(71, 0), 90] })), imp(j({ bin: 5, el: [...arr(71, 0), 0] })),
  imp(j({ bin: 5, el: arr(71, 3) })), imp(j({ bin: 7, el: arr(51, 3) })), imp(j({ bin: 0.5, el: arr(720, 3) })), imp(j({ bin: 1, el: arr(360, 3) })), imp(j({ bin: 2, el: arr(180, 3) })), imp(j({ bin: 360, el: [3] })), imp(j({ bin: 5, el: [...arr(71, 3), null] })), imp(j({ bin: 5, el: [...arr(71, 3), 'x'] })), imp(j({ bin: 5 })), imp(j({ el: arr(7, 3) })), imp(j({ el: arr(8, 3) })), imp(j({ bin: 5, el: arr(72, 3), ty: [...arr(70, 1), 3, 2] })), imp(j({ bin: 5, el: arr(72, 3), ty: [3, ...arr(71, 1)] })), imp(j({ bin: 0, el: [] })), imp(j({ bin: 360, el: [0] })), imp(j({ bin: 1.5, el: arr(240, 1) })), imp(j({ bin: 0.5, el: arr(720, 3) })), imp(j({ bin: 5, el: [...arr(71, 1), 'x'] })), imp(j({ el: 'abc' })), imp('{ not json'), imp('[1, 2]'), imp('  \n {"bin":5,"el":' + j(arr(72, 1)) + '}'), imp('x {"bin":5}'), imp('[')]);
// ---- import: points ----
const pts = (rows) => rows.join('\n');
snap('import points', [imp(pts(['0,5', '90,10', '180,2', '270,8'])), imp(pts(['0 5', '90 10', '180 2'])), imp(pts(['0;5', '90;10'])), imp(pts(['az,el', '0,5', '180,10'])), imp(pts(['0,5', '', '180,10'])), imp('0,5\r\n180,10\r\n'), imp('0,5,extra\n180,10,9'), imp('1\n2\n3'), imp(''), imp('a,b\nc,d'), imp('5,x\ny,5'), imp(pts(['0,5', '180,10']), 10), imp(pts(['0,5', '180,10']), 7), imp(pts(['0,5', '180,10']), 0.5), imp(pts(['0, 5', '180 ,10'])), imp(pts(['0,5', '180,95'])), imp(pts(['  0,5', '180,10'])), imp(pts(['0 , 5', '180  ;  10'])), imp(pts(['10,x', '180,10', '90,y', '270,3']))]);
snap('export', [IO.exportJson({ lat: 51.5, lon: -0.7, horizon: { bin: 5, el: [1, 2], ty: [0, 1] } }), IO.exportJson({ lat: 1, lon: 2, horizon: { bin: 10, el: [3] } })]);
// ---- panorama ----
const raw = (o) => O({ span: '180', left: '45', hz: '50', sens: '30' }, o);
snap('photo values', [raw({}), raw({ span: '' }), raw({ span: '5' }), raw({ span: '10' }), raw({ span: '9.99' }), raw({ span: '360' }), raw({ span: '500' }), raw({ span: 'x' }), raw({ span: '-50' }), raw({ left: '' }), raw({ left: '-45' }), raw({ left: '360' }), raw({ left: '725' }), raw({ left: 'x' }), raw({ hz: '0' }), raw({ hz: '100' }), raw({ sens: '7.5' })].map(IO.photoVals));
snap('photo readout', [IO.photoReadout({ el: [0, 5, 12.34, 0], covered: [true, true, true, false] }, 5), IO.photoReadout({ el: [0, 0], covered: [true, true] }, 2.5), IO.photoReadout({ el: [1, 2, 3], covered: [false, false, true] }, 10), IO.photoReadout({ el: [0.04, 0, 0], covered: [1, 0, 1] }, 5)]);
snap('left edge', [[100, 500, 1000, 180], [100, 0, 1000, 180], [10, 500, 1000, 360], [359.96, 0, 10, 10], [0, 250, 1000, 100], [200, 1000, 1000, 360], [45, 10, 40, 80], [400, 0, 1, 1]].map(a => IO.leftEdgeFor(...a)));
snap('heic', [{ type: 'image/heic', name: 'a.jpg' }, { type: 'image/HEIF', name: 'a.jpg' }, { type: '', name: 'a.HEIC' }, { type: '', name: 'a.heif' }, { type: 'image/jpeg', name: 'a.jpg' }, { type: 'image/jpeg', name: 'heic.jpg' }, { type: '', name: 'a.heic.png' }, { type: '', name: 'a.hei' }, { type: 'image/png', name: 'x.heig' }, { type: 'text/heic-ish', name: '' }].map(IO.isHeic));
const loc = (la, lo) => 'LOC(' + la + ',' + lo + ')';
const exs = [null, undefined, { lat: null, lon: null, heading: null }, { lat: 51.5, lon: -0.7, heading: null }, { lat: null, lon: null, heading: 123.4, headingRef: 'M' }, { lat: 51.5, lon: -0.7, heading: 123.4, headingRef: 'T' }, { lat: 0, lon: 0, heading: 0, headingRef: 'M' }, { lat: 51.5, lon: -0.7, heading: 359.6 }];
snap('exif', [].concat(...[false, true].map(h => exs.map(e => IO.exifHtml(e, h, loc)))));
snap('profiles', [IO.profileHint(false, false), IO.profileHint(false, true), IO.profileHint(true, false), IO.profileHint(true, true)]);
const fd = s => 'D' + s;
const list = [{ createdAt: '2026-01-01', label: 'Garden <1> & "q" it\'s', source: 'scan', maxEl: 24.6, id: 'a1' }, { createdAt: 'b', label: 'x', source: 'photo', maxEl: 5, id: 'b2' }, { createdAt: 'c', label: 'y&', source: 'manual', maxEl: 0.4, id: 'c3' }, { createdAt: 'd', label: 'z', source: 'other<', maxEl: 90, id: 'd4' }, { createdAt: 'e', label: "q'", source: undefined, maxEl: 12, id: 'e5' }];
snap('profile table', [IO.profileTable([], fd), IO.profileTable(list, fd), IO.profileTable([list[0]], fd)]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All obstruction I/O snapshot tests passed');
