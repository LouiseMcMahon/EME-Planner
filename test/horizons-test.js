// Moon position, distance and two-way Doppler against JPL Horizons (an independent numerical ephemeris), 25 hourly points on 2026-12-20
const fs = require('fs'), path = require('path'), A = require('../js/astro.js');
let fails = 0; const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' (' + d + ')' : '')); if (!ok) fails++; };
const rows = fs.readFileSync(path.join(__dirname, 'data', 'horizons-moon-2026-12-20.csv'), 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => l.split(','));
const LAT = 51.4769, LON = 0, AU = 149597870.7, C = 299792.458; let ma = 0, me = 0, mr = 0, md = 0;
for (const r of rows) {
  const t = Date.parse(r[0] + ':00Z'), jd = A.julian(t), tm = A.topo(A.moonVec(jd), A.gmstDeg(jd), LAT, LON);
  ma = Math.max(ma, Math.abs(((tm.az - +r[1]) + 540) % 360 - 180)); me = Math.max(me, Math.abs(tm.el - +r[2])); mr = Math.max(mr, Math.abs(tm.range - +r[3] * AU));
  md = Math.max(md, Math.abs(A.dopplerHz(t, LAT, LON, 432) - (-2 * 432e6 * +r[4] / C)));
}
check('25 hourly points read', rows.length === 25);
check('azimuth and elevation within 0.25 deg of JPL Horizons', ma < 0.25 && me < 0.25, 'worst az ' + ma.toFixed(3) + ', el ' + me.toFixed(3) + ' deg');
check('Moon distance within 0.1 % of JPL (0.004 dB of path loss)', mr / 369000 < 0.001, mr.toFixed(0) + ' km');
check('two-way Doppler within 15 Hz of JPL range rate at 432 MHz (5 Hz at 144, under 1.5 %)', md < 15, md.toFixed(1) + ' Hz');
if (fails) { console.log(fails + ' FAILED'); process.exit(1); } else console.log('All Horizons tests passed');
