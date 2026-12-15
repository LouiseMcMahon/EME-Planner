// Every number and table that js/datatables.js builds for data.html, compared with stored snapshots (see test/snap.js).
// If this fails, a model constant or wording changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/datatables-snapshot-test.js
const DT = require('../js/datatables.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const w = { Model: require('../js/model.js'), Tagger: require('../js/tagger.js'), SegType: require('../js/segtype.js'), Link: require('../js/link.js'), SkyFeatures: require('../js/skyfeatures.js'),
  Astro: require('../js/astro.js'), Atmos: require('../js/atmos.js'), Echo: require('../js/echo.js'), QsoMap: require('../js/qsomap.js'), RainProp: require('../js/rainprop.js'), SkedLoss: require('../js/skedloss.js') };
const out = DT.build(w);
for (const k of Object.keys(out.text).sort()) snap('text ' + k, out.text[k]);
for (const k of Object.keys(out.html).sort()) snap('html ' + k, out.html[k]);
snap('keys', [Object.keys(out.text).sort(), Object.keys(out.html).sort()]);
const noEcho = DT.build(Object.assign({}, w, { Echo: undefined }));
snap('without echo', [Object.keys(noEcho.text).sort(), Object.keys(noEcho.html).sort()]);

// ---- variants with chosen inputs, to hit exact boundaries ----
const E = w.Echo, START = Date.UTC(2010, 0, 1), END = Date.UTC(2011, 0, 1);
const fakeEcho = (el, dop) => Object.assign({}, E, { librationVec: (t, la, lo) => ({ el: el(t) }), dopplerHalfHz: (f, t) => dop(t) });
// samples: the first hour is level with the horizon (excluded), the last is the first hour of 2011 (excluded), the rest rise in steps
const ramp = fakeEcho(t => (t === START || t === START + 3600000 ? 0 : 5), t => (t < START + 7200000 ? 2e6 : t === END ? 1e6 : 1 + (t - START) / 3600000 * 0.5));
const r1 = DT.build(Object.assign({}, w, { Echo: ramp }));
snap('echo spread from the year of samples', [r1.text.vSpreadMed, r1.text.vSpreadMax]);
// a spread whose half-width is exactly 5 Hz in one band, to decide how many decimals to show
const dhFor = f => { let dh = 5000 / f; for (let k = 0; k < 64 && dh * f / 1000 !== 5; k++) dh = k % 2 ? dh * (1 + 1e-15 * k) : dh * (1 - 1e-15 * k); return dh; };
const five = fakeEcho(() => 5, () => dhFor(1296));
check('found a spread of exactly 5 Hz', dhFor(1296) * 1296 / 1000 === 5);
snap('echo table at exactly 5 Hz', DT.build(Object.assign({}, w, { Echo: five })).html.echoTable);
// a feature exactly on the celestial equator, and a band the Handbook has no typical station for
const eq = { name: 'Equator point', ra: 0, dec: 0, inMap: true, note: 'n' };
snap('feature on the equator', DT.build(Object.assign({}, w, { SkyFeatures: Object.assign({}, w.SkyFeatures, { list: [eq, { name: 'South', ra: 15, dec: -0.04, inMap: false, note: 'm' }] }) })).html.featTable);
const BASE = Object.assign({}, w.Link.BASE); delete BASE[432];
snap('band without a typical station', DT.build(Object.assign({}, w, { Link: Object.assign({}, w.Link, { BASE }) })).html.linkLossTable);
const far = Object.assign({}, w.Link, { nearestBand: () => 432 });
snap('bands far from their nearest row', DT.build(Object.assign({}, w, { Link: far })).html.bandTable);
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All data table snapshot tests passed');
