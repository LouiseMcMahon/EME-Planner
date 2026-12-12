// WMM2025 evaluation checked against NOAA's published test values (test/data/WMM2025_TEST_VALUES.txt, from ncei.noaa.gov)
const fs = require('fs'), path = require('path'), W = require('../js/wmm.js');
let fails = 0; const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' (' + d + ')' : '')); if (!ok) fails++; };
const rows = fs.readFileSync(path.join(__dirname, 'data', 'WMM2025_TEST_VALUES.txt'), 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#')).map(l => l.trim().split(/\s+/).map(Number));
let worstN = 0, worstA = 0;
for (const [yr, h, lat, lon, X, Y, Z, H, F, I, D] of rows) {
  const f = W.field(lat, lon, h, yr);
  worstN = Math.max(worstN, Math.abs(f.x - X), Math.abs(f.y - Y), Math.abs(f.z - Z), Math.abs(f.h - H), Math.abs(f.f - F));
  worstA = Math.max(worstA, Math.abs(f.incl - I), Math.abs(f.decl - D) > 180 ? 360 - Math.abs(f.decl - D) : Math.abs(f.decl - D));
}
check('all ' + rows.length + ' NOAA test points: field components within 0.06 nT (NOAA prints 0.1 nT, so rounding alone is 0.05)', worstN < 0.06, 'worst ' + worstN.toFixed(3) + ' nT');
check('inclination and declination within 0.02 deg', worstA < 0.02, 'worst ' + worstA.toFixed(4) + ' deg');
check('decimal year helper', Math.abs(W.decimalYear(Date.UTC(2026, 6, 2, 12)) - 2026.5) < 0.01);
{ const r = W.rotate(3, 4, 0.7); check('frame rotation keeps the vector length (kills sign and operator slips)', Math.abs(Math.hypot(r.X, r.Zg) - 5) < 1e-12);
  const q = W.rotate(1, 0, Math.PI / 2); check('rotating north by 90 deg gives down', Math.abs(q.X) < 1e-12 && Math.abs(q.Zg - 1) < 1e-12);
  const u = W.rotate(0, 1, Math.PI / 2); check('rotating down by 90 deg gives south', Math.abs(u.X + 1) < 1e-12 && Math.abs(u.Zg) < 1e-12); }
if (fails) { console.log(fails + ' FAILED'); process.exit(1); } else console.log('All WMM tests passed');
