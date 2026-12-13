// Exact numbers from js/echo.js (echo over the lunar disk, beam loss, libration and spreading, spectrum), compared with stored snapshots
// (see test/snap.js). If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/echo-snapshot-test.js
const E = require('../js/echo.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('data', [E.R_MOON, E.PROFILE_F, E.PROFILE, E.SPIN, Object.keys(E)]);
const fs = [50, 144, 430, 431, 432, 902, 1000, 1296, 1297, 2304, 3400, 5760, 8000, 8001, 10368, 24048, 47088, 77184, 1e6, 1, 0, -5];
snap('profile', fs.flatMap(f => [E.profile(f), E.profile(f, {}), E.profile(f, { extrapolateAbove8: false }), E.profile(f, { extrapolateAbove8: true }), E.profile(f, null)]));
snap('radius holding a share of the echo', fs.flatMap(f => [0, 0.01, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 0.999, 1, 1.5].map(q => E.radiusFor(f, q))).concat([E.radiusFor(24048, 0.5, { extrapolateAbove8: false }), E.radiusFor(24048, 0.99, { extrapolateAbove8: false })]));
const beams = [undefined, 0, -1, 0.5, 1, 2, 5, 10.5, 20, 60, 180];
snap('beam fraction', [144, 432, 1296, 10368, 77184].flatMap(f => [[undefined, undefined], [10, undefined], [10, 10], [2, 2], [5, 20], [1, 1], [0.3, 0.3], [180, 180]].flatMap(([a, b]) => [E.beamFraction(f, a, b), E.beamFraction(f, a, b, 356400), E.beamFraction(f, a, b, 406700), E.beamFraction(f, a, b, 0), E.beamFraction(f, a, b, undefined, { extrapolateAbove8: false })])));
snap('beam loss', [144, 432, 1296, 10368, 77184].flatMap(f => beams.flatMap(b => [E.beamLossDb(f, b, b), E.beamLossDb(f, b, undefined, 384400), E.beamLossDb(f, b, 10, 360000, { extrapolateAbove8: false })])));
// dates and places for the libration
const when = [Date.UTC(2026, 11, 12, 0), Date.UTC(2026, 11, 12, 12), Date.UTC(2026, 5, 1, 6), Date.UTC(2010, 0, 1), Date.UTC(2000, 0, 1, 12), Date.UTC(2040, 6, 4, 18), Date.UTC(2026, 11, 20, 3)];
const places = [{ lat: 40, lon: -75 }, { lat: 51.5, lon: -0.7 }, { lat: -34, lon: 151 }, { lat: 0, lon: 0 }, { lat: 89, lon: 10 }, { lat: -60, lon: -120 }];
const jds = when.map(t => 2440587.5 + t / 86400000);
snap('pole of the Moon', jds.map(E.moonPoleJ2000));
snap('precession', jds.flatMap(jd => [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.6, -0.48, 0.64]].map(v => E.precess(v, jd))));
snap('libration vector', when.flatMap(t => places.map(p => E.librationVec(t, p.lat, p.lon))));
snap('echo half width', [144, 432, 1296, 10368].flatMap(f => when.slice(0, 4).flatMap(t => places.slice(0, 4).flatMap((a, i) => [E.dopplerHalfHz(f, t, a), E.dopplerHalfHz(f, t, a, places[(i + 1) % 4]), E.dopplerHalfHz(f, t, a, undefined), E.dopplerHalfHz(f, t, a, null)]))));
// spectrum
const specs = [{}, { n: 20 }, { n: 50, beamA: 10, beamB: 10 }, { n: 200, beamA: 5 }, { n: 200, beamB: 5 }, { n: 7, beamA: 2, beamB: 8 }, { n: 100, dKm: 356400 }, { n: 100, dKm: 406700 }, { n: 64, extrapolateAbove8: false }, { n: 0 }, { n: 1 }, { n: 2 }, { beamA: 0.3, beamB: 0.3 }];
snap('spectrum', [144, 1296, 10368, 24048].flatMap(f => specs.map(o => E.spectrum(f, o))));
snap('spectrum without options', [E.spectrum(432), E.spectrum(432, undefined), E.spectrum(432, null)]);
const sp = E.spectrum(432, { n: 100 }), sp2 = E.spectrum(10368, { n: 40, beamA: 4, beamB: 4 });
const bw = [0, 0.5, 1, 2.7, 5, 50, 100, 200, 1000, 1e6, -5];
snap('in-band fraction', [sp, sp2].flatMap(s => [0, -3, NaN, 1, 10, 50, 100, 500, 1e4].flatMap(f0 => bw.map(b => E.inBandFraction(s, f0, b)))));
snap('in-band edges', [[10, 20], [10, 19.99], [10, 20.01], [10, 0], [0.5, 1], [3.3, 6.6], [3.3, 6.5], [3.3, 6.7]].map(([f0, b]) => E.inBandFraction(sp, f0, b)));
snap('spreading loss', [sp, sp2].flatMap(s => [1, 5, 20, 100, 400].flatMap(f0 => [0, 1, 2.7, 15, 50, 250, 1e5].map(b => E.spreadLossDb(s, f0, b)))));
snap('autocorrelation widths', [sp, sp2, E.spectrum(144, { n: 100 }), E.spectrum(24048, { n: 100, beamA: 1, beamB: 1 }), E.spectrum(432, { n: 3 }), E.spectrum(432, { n: 2 }), [1], [0.5, 0.5], [0, 1, 0], [1, 0, 0, 0], new Array(10).fill(0.1), [0.25, 0.25, 0.25, 0.25]].map(E.acfWidths));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All echo snapshot tests passed');
