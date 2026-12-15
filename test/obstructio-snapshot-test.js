// Exact results of js/obstructio.js (saved-profile wording), compared with stored snapshots (see test/snap.js).
// Run: node test/obstructio-snapshot-test.js
const IO = require('../js/obstructio.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('profiles', [IO.profileHint(false, false), IO.profileHint(false, true), IO.profileHint(true, false), IO.profileHint(true, true)]);
const fd = s => 'D' + s;
const list = [{ createdAt: '2026-01-01', label: 'Garden <1> & "q" it\'s', source: 'scan', maxEl: 24.6, id: 'a1' }, { createdAt: 'b', label: 'x', source: 'photo', maxEl: 5, id: 'b2' }, { createdAt: 'c', label: 'y&', source: 'manual', maxEl: 0.4, id: 'c3' }, { createdAt: 'd', label: 'z', source: 'other<', maxEl: 90, id: 'd4' }, { createdAt: 'e', label: "q'", source: undefined, maxEl: 12, id: 'e5' }];
snap('profile table', [IO.profileTable([], fd), IO.profileTable(list, fd), IO.profileTable([list[0]], fd)]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All obstruction I/O snapshot tests passed');
