// Exact wording and thresholds of js/scanlogic.js, compared with stored snapshots (see test/snap.js). Run: node test/scanlogic-snapshot-test.js
const SL = require('../js/scanlogic.js'), O = require('../js/orient.js'), A = require('../js/astro.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const OO = (...o) => Object.assign({}, ...o);

// ---- compass: with the sensor maths replaced by chosen numbers, so thresholds can be hit exactly ----
const azEl = O.azEl, basis = O.cameraBasis;
const withEl = (el, az, f) => { O.azEl = () => ({ az, el }); try { return f(); } finally { O.azEl = azEl; } };
const learn = [];
for (const el of [0, 39.999, 40, 40.001, -39.999, -40, -40.001, 90]) for (const auto of [null, 100]) learn.push(withEl(el, 30, () => SL.learnOffset(auto, 200, { alpha: 1, beta: 2, gamma: 3 })));
for (const [auto, wch, az] of [[null, 10, 350], [359, 100, 0], [10, 100, 0], [100, 100, 0], [100, 280, 0], [350, 5, 10], [0, 180, 0], [0, 179, 0], [0, 181, 0], [200, 20, 40]]) learn.push(withEl(0, az, () => SL.learnOffset(auto, wch, { alpha: 0, beta: 90, gamma: 0 })));
snap('learn offset', learn);
learn.length = 0;
for (const e of [{ alpha: 0, beta: 90, gamma: 0 }, { alpha: 100, beta: 90, gamma: 0 }, { alpha: 100, beta: 50, gamma: 10 }, { alpha: 100, beta: 20, gamma: 0 }, { alpha: 300, beta: 80, gamma: -20 }]) learn.push(SL.learnOffset(null, 123, e), SL.learnOffset(50, 123, e));
snap('learn offset with real attitudes', learn);
const states = [];
for (const manualOffset of [null, 0, 12]) for (const absolute of [false, true]) for (const autoOffset of [null, 0, 33]) states.push([SL.baseOffset({ manualOffset, absolute, autoOffset }), SL.calibrated({ manualOffset, absolute, autoOffset }), SL.manualOffsetFor({ manualOffset, absolute, autoOffset }, 100, { az: 95.5 }), SL.manualOffsetFor({ manualOffset, absolute, autoOffset }, 5, { az: 355 })]);
snap('offsets by state', states);
snap('calibration and mark text', [SL.calibrationText(123.4, 'Sun', { el: 10.04 }, 12.26), SL.calibrationText(0, 'landmark', { el: -1 }, null), SL.calibrationText(359.6, 'Moon', { el: 0 }, undefined), SL.calibrationText(10, 'x', { el: 5 }, 0), SL.markText({ az: 200.4, el: 12.34 }), SL.markText({ az: 359.5, el: 0 })]);
const t0 = Date.UTC(2026, 11, 12, 12);
snap('sun and moon', [SL.bodyAt(A, 'sun', null, 0, t0), SL.bodyAt(A, 'moon', undefined, 0, t0), SL.bodyAt(A, 'sun', 51.5, -0.7, t0), SL.bodyAt(A, 'moon', 51.5, -0.7, t0 + 3 * 3600000), SL.bodyAt(A, 'sun', 51.5, -0.7, t0 + 12 * 3600000), SL.bodyAt(A, 'moon', 0, 0, t0), SL.bodyAt(A, 'sun', 0, 0, t0 + 6 * 3600000)]);
const stubA = { julian: () => 1, gmstDeg: () => 2, sunVec: () => 's', moonVec: () => 'm', topo: (v, g, la, lo) => ({ el: v === 's' ? 0 : -0.001, v, g, la, lo }) };
snap('body at exactly the horizon', [SL.bodyAt(stubA, 'sun', 10, 20, 0), SL.bodyAt(stubA, 'moon', 10, 20, 0)]);

// ---- motion ----
const ab = O.angleBetween;
const withAngle = (fn, f) => { O.angleBetween = fn; try { return f(); } finally { O.angleBetween = ab; } };
const pose = { b: { f: 'pf', r: 'pr' }, t: 1000 }, cur = { f: 'cf', r: 'cr' };
const sp = [];
for (const [df, dr] of [[3, 5], [5, 3], [4, 4], [0, 0]]) for (const now of [2000, 1000, 500, 1500]) sp.push(withAngle((a, b) => (a === 'cf' ? df : dr), () => SL.turnSpeed(pose, cur, now, 7.5)));
sp.push(SL.turnSpeed(null, cur, 2000, 7.5), SL.turnSpeed(undefined, cur, 2000, 0));
snap('turn speed', sp);
const mv = [];
for (const [df, dr] of [[0, 0], [2.5, 2.5], [2.5001, 0], [0, 2.5001], [2.4999, 2.4999], [3, 3], [2.5, 0], [0, 2.5]]) mv.push(withAngle((a, b) => (a === 'cf' ? df : dr), () => SL.viewMoved(cur, { f: 'lf', r: 'lr' })));
mv.push(SL.viewMoved(cur, null), SL.viewMoved(cur, undefined));
snap('view moved', mv);

// ---- field of view ----
const ev = (o) => OO({ n: 12, spanDeg: 60, spreadDeg: 2.4, fovDeg: 63.456 }, o);
snap('fov text', [SL.fovText(null), SL.fovText(undefined), SL.fovText(ev({})), SL.fovText(ev({ n: 3, spanDeg: 12.5, spreadDeg: 0, fovDeg: 70 }))]);
snap('fov done', [null, undefined, ev({}), ev({ n: 11 }), ev({ n: 13 }), ev({ spanDeg: 59.99 }), ev({ spanDeg: 61 }), ev({ spreadDeg: 2.5 }), ev({ spreadDeg: 2.4999 }), ev({ spreadDeg: 0 })].map(SL.fovDone));
snap('fov result', [34.99, 35, 35.01, 63.45, 114.99, 115, 115.01, 0, 200].map(d => SL.fovResult(ev({ fovDeg: d }))).concat([SL.fovResult(ev({ n: 20, spanDeg: 99.5, spreadDeg: 1.25, fovDeg: 70.04 }))]));
snap('fov stopped', [SL.fovStopped(null), SL.fovStopped(undefined), SL.fovStopped(ev({})), SL.fovStopped(ev({ fovDeg: 90.04 }))]);

// ---- saving ----
snap('escaping and ids', [SL.esc('a<b>&"c\'d'), SL.esc(5), SL.newSiteId(123456789, 0.123456789), SL.newSiteId(0, 0.5), SL.newSiteId(36, 0.999999), SL.targetLabel(null), SL.targetLabel({ name: 'Back <garden> & "x"' }), SL.targetLabel(undefined), SL.gpsFallbackText({ lat: 51.50004, lon: -0.70006 })]);
const hz = (el, ty, tq) => ({ bin: 5, el, ty, tq });
snap('degrees of type', [[hz([5, 5, 0, 5], [0, 1, 2, 2]), 0], [hz([5, 5, 0, 5], [0, 1, 2, 2]), 1], [hz([5, 5, 0, 5], [0, 1, 2, 2]), 2], [hz([5, 5, 0, 5]), 0], [hz([5, 5, 0, 5]), 1], [hz([0.5, 0, 0]), 0], [hz([0, 0]), 0], [{ bin: 2.5, el: [1, 1, 1], ty: [1, 1, 0] }, 1]].map(([h, k]) => SL.degOfType(h, k)));
const base = { m: { activeSite: 's1', sites: [{ id: 's1', name: 'Back <garden>' }], horizon: hz([10.4, 0, 5, 20.6], [0, 0, 1, 2], [50, 50, 50, 50]) }, newSite: false, photo: null, wantPhoto: false, synced: false };
const sv = [];
for (const newSite of [false, true]) for (const [photo, wantPhoto] of [[null, false], [null, true], [{ kb: 123 }, true], [{ kb: 5 }, false]]) for (const synced of [false, true]) sv.push(SL.savedLines(OO(base, { newSite, photo, wantPhoto, synced })));
sv.push(SL.savedLines(OO(base, { m: OO(base.m, { activeSite: null }) })), SL.savedLines(OO(base, { m: OO(base.m, { activeSite: 'zz' }) })), SL.savedLines(OO(base, { m: OO(base.m, { sites: undefined }) })), SL.savedLines(OO(base, { m: OO(base.m, { horizon: hz([0, 0, 0, 0]) }) })));
for (const tq of [[0, 0, 0, 0], [-1, -1, -1, -1], [100, 100, 100, 100], [101, 101, 101, 101], [-1, 0, 100, 101], [60, -1, 60, 50]]) sv.push(SL.savedLines(OO(base, { m: OO(base.m, { horizon: hz([10, 10, 10, 0], [0, 1, 2, 0], tq) }) })));
sv.push(SL.savedLines(OO(base, { m: OO(base.m, { horizon: hz([3, 3], undefined, undefined) }) })), SL.savedLines(OO(base, { m: OO(base.m, { horizon: { bin: 2.5, el: [10, 10, 0], tq: [10, 10, 10] } }) })));
snap('saved lines', sv);
snap('save verdict', [[true, true], [true, false], [false, true], [false, false]].map(a => SL.saveVerdict(...a)));
snap('download json', [SL.downloadJson({ lat: 51.5, lon: -0.7, horizon: { bin: 5, el: [1, 2], ty: [0, 1] } }), SL.downloadJson({ lat: 1, lon: 2, horizon: { bin: 10, el: [3] } })]);
void basis;

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All scan logic snapshot tests passed');
