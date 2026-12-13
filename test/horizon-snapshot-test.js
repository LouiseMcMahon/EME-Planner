// Exact results of js/horizon.js (obstruction profile helpers), compared with stored snapshots (see test/snap.js). Run: node test/horizon-snapshot-test.js
const H = require('../js/horizon.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const full = (bin, o) => { const h = H.makeHorizon(bin, 0); h.el = h.el.map((_, i) => (i * 7) % 23 / 2); if (o && o.ty) h.ty = h.el.map((_, i) => i % 3); if (o && o.tq) h.tq = h.el.map((_, i) => (i * 13) % 102 - 1); if (o && o.dp) h.dp = h.el.map((_, i) => (i % 4) * 2); if (o && o.photo) h.photo = { name: 'x', n: 3 }; return h; };
snap('make', [H.makeHorizon(), H.makeHorizon(10), H.makeHorizon(5, 3), H.makeHorizon(2.5, 1), H.makeHorizon(7, 0), H.makeHorizon(90, 20), H.makeHorizon(360, 1), H.makeHorizon(0.5, 0.5).el.length]);
const azs = [0, 0.001, 4.999, 5, 5.001, 7.5, 89.999, 90, 179.5, 180, 270, 359.999, 360, 360.001, 365, 725, -0.001, -5, -5.001, -180, -360, -365, 1e6, -1e6];
for (const bin of [5, 10, 2.5, 7.5]) { const h = full(bin, { ty: true, dp: true });
  snap('lookups bin ' + bin, azs.map(a => [H.horizonAt(h, a), H.typeAt(h, a), H.depthAt(h, a)])); }
const plain = full(5);
snap('lookups without types', azs.map(a => [H.typeAt(plain, a), H.depthAt(plain, a)]));
const zeros = full(10, {}); zeros.ty = zeros.el.map(() => 0); zeros.dp = zeros.el.map(() => 0);
snap('zero types', [H.typeAt(zeros, 5), H.depthAt(zeros, 5)]);
const nulls = full(10, {}); nulls.ty = nulls.el.map(() => null); nulls.dp = nulls.el.map(() => undefined); snap('null types', [H.typeAt(nulls, 5), H.depthAt(nulls, 5)]);
const withAll = full(5, { ty: true, tq: true, dp: true, photo: true });
snap('resample', [5, 10, 2.5, 20, 7.5, 3, 15, 90, 1, 0.5].flatMap(b => [H.resampleHorizon(withAll, b), H.resampleHorizon(full(5), b), H.resampleHorizon(full(10, { ty: true }), b), H.resampleHorizon(full(10, { tq: true }), b), H.resampleHorizon(full(10, { dp: true }), b), H.resampleHorizon(full(10, { photo: true }), b)]));
const cl = full(5, { ty: true, tq: true, dp: true, photo: true }), c2 = H.cloneHorizon(cl); c2.el[0] = 99; c2.ty[0] = 99; c2.tq[0] = 99; c2.dp[0] = 99; c2.photo.n = 99;
snap('clone', [H.cloneHorizon(cl), H.cloneHorizon(full(5)), H.cloneHorizon(full(10, { ty: true })), H.cloneHorizon(full(10, { tq: true })), H.cloneHorizon(full(10, { dp: true })), H.cloneHorizon(full(10, { photo: true })), cl.el[0], cl.ty[0], cl.tq[0], cl.dp[0], cl.photo.n]);
// painting
const paint = (az0, az1, el, o, bin) => { const h = H.makeHorizon(bin || 10, 5); h.el = h.el.map((_, i) => i % 5); H.paintBlock(h, az0, az1, el, o); return h; };
snap('paint', [[0, 90], [90, 0], [350, 10], [10, 350], [45, 45], [0, 360], [0, 359.99], [5, 5], [5, 15], [4.99, 5.01], [355, 5], [0, 4.99], [0, 5], [95, 105], [94.99, 105.01], [-10, 10], [350, 370], [100, 100.01]].flatMap(([a, b]) => [paint(a, b, 12), paint(a, b, 2), paint(a, b, 2, { force: true }), paint(a, b, 12, { force: false }), paint(a, b, 9, { ty: 1 }), paint(a, b, 9, { ty: 0 }), paint(a, b, 9, { dp: 6 }), paint(a, b, 9, { dp: 0 }), paint(a, b, 9, { ty: 2, dp: 4, force: true }), paint(a, b, 9, {}), paint(a, b, 9, null), paint(a, b, 9, undefined)]));
snap('paint with existing fields', (() => { const h = full(10, { ty: true, tq: true, dp: true }), before = [h.ty.slice(), h.tq.slice(), h.dp.slice()]; H.paintBlock(h, 20, 60, 30, { ty: 2, dp: 3 }); return [before, h]; })());
snap('paint with types only', (() => { const h = full(10, {}); H.paintBlock(h, 20, 60, 30, { ty: 1 }); H.paintBlock(h, 100, 120, 3, { dp: 5 }); return h; })());
const bad = [];
for (const o of ['x', 5, true, Symbol.iterator]) { try { H.paintBlock(full(10), 0, 10, 5, o); bad.push('no error'); } catch (e) { bad.push(e.name + ': ' + e.message); } }
snap('paint with a wrong options value', bad);
// from points
const P = (a, e) => ({ az: a, el: e });
snap('from points', [[], [P(0, 10)], [P(90, 10)], [P(0, 0), P(180, 20)], [P(180, 20), P(0, 0)], [P(0, 10), P(90, 20), P(180, 5), P(270, 15)], [P(350, 10), P(10, 20)], [P(45, 5), P(315, 25)], [P(720, 5), P(-90, 15)], [P(2.5, 9), P(2.5, 3)], [P(100, 1), P(100, 8), P(200, 4)], [P(0, 0.04), P(0, 0.06)],
  [P(5, 1), P(10, 2), P(15, 3), P(20, 4)], [P(2.5, 10), P(7.5, 20)], [P(360, 5), P(180, 15)], [P(0, 1), P(180, 2), P(359.9, 3)], [P(33.3, 12.34), P(222.2, 1.11), P(300, 0.05)]].flatMap(p => [H.horizonFromPoints(p), H.horizonFromPoints(p, 10), H.horizonFromPoints(p, 2.5), H.horizonFromPoints(p, 7.5)]));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All horizon snapshot tests passed');
