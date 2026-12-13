// Every value exported by js/skyfeatures.js (wording, positions, thresholds), compared with stored snapshots (see test/snap.js).
// If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/skyfeatures-snapshot-test.js
const api = require('../js/skyfeatures.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
for (const k of Object.keys(api).sort()) snap('skyfeatures ' + k, api[k]);
snap('skyfeatures keys', Object.keys(api));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All skyfeatures snapshot tests passed');
