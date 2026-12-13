// Exact numbers from js/groundprop.js (ground permittivity, Fresnel coefficients, ground gain and noise), compared with stored snapshots (see test/snap.js).
// If this fails a documented value changed: review data.html first, then refresh with SNAP_UPDATE=1 node test/groundprop-snapshot-test.js
const G = require('../js/groundprop.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
snap('data', [G.GROUNDS, G.ROUGH_K, G.PATTERN_FLOOR_DB, G.T_GROUND, Object.keys(G)]);
const freqs = [1, 10, 11, 30, 50, 100, 144, 222, 300, 432, 540, 760, 902, 1000, 1296, 2304, 2900, 3400, 5760, 9600, 10368, 10400, 10401, 24048, 77184, 1e6];
snap('conductivity', Object.keys(G.GROUNDS).flatMap(k => freqs.map(f => G.sigmaAt(G.GROUNDS[k], f))));
snap('permittivity', Object.keys(G.GROUNDS).flatMap(k => [50, 432, 1296, 10368].map(f => G.epsC(G.GROUNDS[k], f))));
const psis = [0, 0.1, 0.5, 1, 2, 5, 10, 20, 30, 45, 60, 80, 89, 90];
snap('Fresnel', Object.keys(G.GROUNDS).flatMap(k => [50, 144, 432, 1296, 10368].flatMap(f => psis.map(p => G.fresnel(f, p, G.GROUNDS[k])))));
const fr = G.fresnel(432, 12, G.GROUNDS.wet);
snap('polarisation', ['h', 'v', 'c', 'adj', undefined, 'x', null].map(p => G.gammaFor(p, fr)));
snap('roughness', [144, 432, 1296, 10368].flatMap(f => [0, 0.5, 2, 10, 45, 90].flatMap(p => [0, undefined, 0.01, 0.1, 1].map(s => G.roughFactor(f, p, s)))));
snap('beam pattern', [[0, 10], [1, 10], [5, 10], [10, 10], [20, 10], [30, 10], [-5, 10], [50, 10], [90, 10], [6, 12.3], [3, 2], [100, 0.5], [0, 0.5], [2.5, 5], [7, 5], [12, 5]].map(([o, h]) => G.beamRel(o, h)));
snap('first lobe', [144, 432, 1296].flatMap(f => [0.1, 1, 2, 5, 10, 20, 100, 1000].map(h => G.firstLobeDeg(f, h))).concat([G.firstLobeDeg(300, 74.948), G.firstLobeDeg(300, 74.9481), G.firstLobeDeg(300, 74.9479)]));
const base = { f: 432, el: 20, hM: 3, beam: 10, ground: 'wet', pol: 'h', roughM: 0.1 };
const variants = [{}, { f: 144 }, { f: 1296 }, { f: 10368 }, { el: 0.1 }, { el: 1 }, { el: 5 }, { el: 45 }, { el: 89 }, { hM: 0.5 }, { hM: 10 }, { beam: 3 }, { beam: 60 }, { ground: 'medium' }, { ground: 'dry' }, { ground: 'sea' }, { pol: 'v' }, { pol: 'c' }, { pol: 'adj' }, { pol: undefined },
  { roughM: 0 }, { roughM: 1 }, { roughM: undefined }, { aimEl: 5 }, { aimEl: 20 }, { aimEl: 60 }, { aimEl: 0 }, { aimEl: -5 }, { aimEl: undefined }, { ground: 'none' }, { ground: undefined }, { hM: 0 }, { hM: -1 }, { hM: NaN }, { el: 0 }, { el: -3 }, { el: NaN }, { beam: 0 }, { beam: 0, aimEl: 0 }, { beam: 0, el: 0 }, { beam: 0, aimEl: -1 }, { beam: 0, aimEl: 3 }, { beam: -2 }, { beam: undefined }, { f: 50, hM: 12, el: 3 }, { f: 432, hM: 3, el: 5, ground: 'sea', pol: 'v' }, { el: 20, aimEl: 20.0001 }];
snap('ground gain', variants.map(v => G.groundGain(Object.assign({}, base, v))));
snap('ground gain sweep', [144, 432, 1296].flatMap(f => [1, 3, 8].flatMap(h => [2, 6, 12, 25, 50].flatMap(el => ['h', 'v', 'c'].map(pol => { const r = G.groundGain({ f, el, hM: h, beam: 12, ground: 'medium', pol, roughM: 0.05 }); return r && r.db; })))));
snap('ground noise', variants.map(v => G.groundNoiseK(Object.assign({}, base, v))).concat([G.groundNoiseK({ f: 432, el: -3, beam: 10, ground: 'wet', pol: 'h' }), G.groundNoiseK({ f: 432, el: 0, beam: 10, ground: 'wet', pol: 'h' }), G.groundNoiseK({ f: 432, el: 0.05, beam: 10, ground: 'wet', pol: 'h' }), G.groundNoiseK({ f: 432, el: 0.1, beam: 10, ground: 'wet', pol: 'h' }), G.groundNoiseK({ f: 432, el: 0.2, beam: 10, ground: 'wet', pol: 'h' }), G.groundNoiseK({ f: 432, el: 30, beam: 10, ground: 'wet', pol: 'h', aimEl: -10 })]));
snap('ground noise sweep', [144, 1296].flatMap(f => [5, 20].flatMap(beam => [-5, 0, 2, 5, 10, 30].flatMap(el => ['h', 'v', 'c'].map(pol => G.groundNoiseK({ f, el, beam, ground: 'wet', pol }))))));
snap('complementary error function', [-6, -3, -1, -0.5, -0.001, 0, 0.001, 0.5, 1, 2, 3, 6, 10, 0.123456].map(G.erfc));
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All ground propagation snapshot tests passed');
