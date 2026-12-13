// Exact numbers from js/link.js (Handbook equations: path loss, noise temperatures, power, signal-to-noise, polarisation), compared with stored snapshots
// (see test/snap.js). If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/link-snapshot-test.js
const L = require('../js/link.js'), A = require('../js/astro.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const keys = Object.keys(L).sort();
snap('keys', keys);
const fs = [50, 70, 144, 222, 432, 902, 1296, 2304, 3400, 5760, 10368, 24048, 47088, 77184];
snap('path loss', fs.flatMap(f => [L.pathLossDb(f), L.pathLossDb(f, 356400), L.pathLossDb(f, 406700), L.pathLossDb(f, 0), L.pathLossDb(f, undefined)]));
snap('dish gain', fs.flatMap(f => [0.5, 1, 1.8, 2.4, 3, 10].map(d => L.dishGainDb(d, f))));
snap('receiver temperature', [0, 0.1, 0.5, 1, 2, 3.5, 5, 10, -1].map(nf => [L.trFromNf(nf), L.nfFromTr(L.trFromNf(nf))]).concat([[L.nfFromTr(0), L.nfFromTr(50), L.nfFromTr(290), L.nfFromTr(1000)]]));
snap('moon temperature fit', [L.MOON_PHASE_FIT, fs.map(L.moonPhaseAmp)]);
snap('moon temperature by phase', fs.flatMap(f => [undefined, null, 0, 45, 90, 180, 270, 360, -90, 720].map(p => L.moonTempK(f, p))).concat([L.moonTempK(0, 10), L.moonTempK(-5, 10), L.moonTempK(NaN, 10), L.moonTempK(undefined, undefined), L.moonTempK('x', 10)]));
snap('moon filling the beam', [[0, 384400], [-1, 384400], [NaN, 384400], [0.5, 384400], [1, 384400], [2, 384400], [5, 384400], [10, 384400], [30, 384400], [180, 384400], [5, 356400], [5, 406700], [5, 0], [5, undefined], [5, 384400, 300], [5, 384400, 0], [5, 384400, undefined], [0.5, 384400, 100], [20, 384400, 250]].map(a => L.moonTemp(...a)));
const base = { f: 432, skyK: 25, beam: 10, nf: 0.5 };
const variants = [{}, { f: 144 }, { f: 1296 }, { f: 2304 }, { f: 10368, el: 30 }, { f: 10368, el: 5 }, { f: 10368, el: 90 }, { f: 999, el: 30 }, { f: 1000, el: 30 }, { f: 1001, el: 30 }, { f: 10368, el: 0 }, { f: 10368, el: -3 }, { f: 10368, el: undefined }, { f: 10368, el: 30, atm: 12 }, { f: 432, el: 30 }, { atm: 3 }, { atm: 0 }, { side: 50 }, { side: 0 },
  { extraK: 20 }, { extraK: 0 }, { rxLoss: 1 }, { rxLoss: 0 }, { rxLoss: 3.5 }, { rxLoss: undefined }, { tr: 60 }, { tr: 0 }, { tr: undefined, nf: 2 }, { tr: undefined, nf: undefined }, { nf: 0 }, { beam: 3 }, { beam: 0 }, { beam: undefined }, { dKm: 356400 }, { dKm: 406700 }, { moonPhase: 90 }, { moonPhase: 0 }, { moonPhase: undefined }, { moonPhase: null }, { skyK: 1000 }, { skyK: 0 }, { f: 47088 }, { f: 47088, el: 20 }, { f: 77184, el: 20 }, { f: 70 }, { f: 222 }, { f: 3400 }, { f: 5760, el: 45, rxLoss: 2, extraK: 5, side: 20, moonPhase: 200 }];
snap('system temperature', variants.map(v => L.systemTemp(Object.assign({}, base, v))));
snap('noise power', [[50, 50], [85, 2.7], [310, 50], [3500, 2500], [10, 1], [0, 50], [100, 0], [100, -5]].map(a => L.noiseDbw(...a)));
const tx = { pt: 100, gt: 25, gr: 25, f: 432 };
snap('received power', [{}, { pt: 1 }, { pt: 1000 }, { gt: 30 }, { gr: 10 }, { txLoss: 1.5 }, { txLoss: 0 }, { txLoss: undefined }, { rxLoss: 2 }, { rxLoss: 0 }, { rxLoss: undefined }, { f: 144 }, { f: 10368 }, { dKm: 356400 }, { dKm: 406700 }, { dKm: 0 }, { dKm: undefined }].map(v => L.rxPowerDbw(Object.assign({}, tx, v))));
snap('signal to noise', [[tx, 85, 50], [tx, 300, 50], [tx, 85, 2.7], [Object.assign({}, tx, { txLoss: 1, rxLoss: 1 }), 85, 50], [Object.assign({}, tx, { pt: 1500, gt: 31, gr: 31 }), 150, 2500]].map(([o, ts, bw]) => L.snrDb(o, ts, bw)));
snap('required power', [[3, 25, 25, 260, 85, 50], [-24.8, 20, 20, 250, 100, 2500], [0, 0, 0, 0, 1, 1], [10, 30, 35, 270, 70, 2.7], [3, 25, 25, 260, 85, 0]].map(a => L.reqPowerDbw(...a)));
const jd = A.julian(Date.UTC(2026, 11, 12, 3, 30)), mv = A.moonVec(jd), gm = A.gmstDeg(jd);
snap('spatial offset', [[51.5, -0.7, 40, -75], [51.5, -0.7, -34, 151], [40, -75, 40, -75], [0, 0, 0, 90], [0, 0, 0, 180], [89, 0, -89, 180], [51.5, -0.7, 51.5, 0.3], [10, 20, 30, 40], [-45, 100, 60, -100], [0, 0, 90, 0], [0, 0, 0, -90], [0, 0, 0, 90], [0, 90, 0, 0], [0, -90, 0, 0]].flatMap(([a, b, c, d]) => [L.spatialOffsetDeg(mv, gm, a, b, c, d), L.spatialOffsetDeg(mv, gm + 90, a, b, c, d), L.spatialOffsetDeg([1, 0, 0], 0, a, b, c, d), L.spatialOffsetDeg([0, 0, 5], 0, a, b, c, d)]));
snap('polarisation loss', [0, 1, 10, 30, 45, 60, 80, 85, 88, 89, 89.4, 89.5, 90, 91, 100, 135, 180, 270, -30, -90, 360, 0.5, 89.99].map(L.polLossDb));
snap('wavelength', fs.map(L.lam));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All link budget snapshot tests passed');
