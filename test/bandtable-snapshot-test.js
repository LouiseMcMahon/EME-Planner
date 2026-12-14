// Exact table, band list and wording of js/bandtable.js, compared with stored snapshots (see test/snap.js). Run: node test/bandtable-snapshot-test.js
const BT = require('../js/bandtable.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('bands, columns, polarisations', { b: BT.BANDS, c: BT.COLS, p: BT.POLS });
snap('empty table', () => BT.tableHtml({ freq: 144 }));
snap('filled table', () => BT.tableHtml({ freq: 2320, ants: { 144: { beam: 12, dish: 3, gain: -2.5, pw: 500, txLoss: 1, rxLoss: 0.5, nf: 0.4, hM: 6, pointErr: 0.3, pol: 'adj' }, 432: { pol: 'c', gain: '"<&>\'' }, 77184: { pol: 'h' }, 50: { pol: 'v' } } }));
snap('no settings object', () => BT.tableHtml({ freq: 0 }));
process.exit(fail ? 1 : 0);
