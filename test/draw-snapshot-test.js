// Exact drawing output of js/skydraw.js and js/daydraw.js for many situations, compared with stored snapshots (see test/snap.js).
// The same drawing was compared pixel for pixel with the original page code, so the snapshots describe the drawing the page always had.
// Run: node test/draw-snapshot-test.js
const PVW = require('../js/planview.js'), SKF = require('../js/skyfeatures.js'), SD = require('../js/skydraw.js'), DD = require('../js/daydraw.js'), M = require('../js/model.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const recorder = () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, k) => (k === 'measureText' ? s => ({ width: 6 * String(s).length }) : (...a) => { calls.push([k, ...a]); }), set: (_, k, v) => { calls.push(['=' + k, v]); return true; } });
  return { ctx, calls };
};

// Made-up samples, so every branch is reached on purpose: states 0-3 with grades and foliage loss, the Sun and the DX Moon crossing the horizon, mutual windows.
function synth(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const ph = i / 720 * 2 * Math.PI, el = 40 * Math.sin(ph + 0.4) + 3, sunEl = 35 * Math.sin(ph - 1) - 5, dxEl = 30 * Math.sin(ph + 2) - 2;
    const state = el < 0 ? 0 : i % 97 < 12 ? 1 : i % 89 < 9 ? 2 : 3;
    out.push({ t: i * 120000, az: (i * 0.37) % 360, el, sunAz: (100 + i * 0.3) % 360, sunEl, dxEl, state, grade: i % 3, loss: i % 5 === 0 ? 1.5 : 0, mutual: i % 11 < 4 && el > 0 && dxEl > 0, ceiling: 5 + 10 * Math.abs(Math.sin(i / 50)) + (i % 70 === 0 ? -9 : 0) });
  }
  quirks(out);
  return out;
}
function quirks(out) {
  out[3].az = 5; out[4].az = 355;                                              // a track that wraps through north must not be joined across the chart
  out[10].el = -2.5; out[11].el = 0; out[12].el = -1; out[13].el = 4;        // at and just below the horizon: the Moon line starts only once it is up
  out[60].state = 0; out[60].el = out[61].el = 15;                            // state 0 with the Moon above zero: drawn in grey
  out[100].dxEl = 10; out[800].dxEl = 0; out[801].dxEl = 10;                  // exactly at the DX minimum elevation
  out[20].sunEl = 0; out[21].sunEl = -1; out[22].sunEl = 0; out[23].sunEl = 1;
  out[30].el = 0; out[31].el = 1; out[40].el = 1; out[41].el = 0;             // the Moon exactly on the horizon at either end of a segment
  out[50].az = 100; out[51].az = 190; out[50].el = out[51].el = 20; out[52].az = 10; out[53].az = 100; out[52].el = out[53].el = 20;   // exactly 90 degrees apart, and just not
}
const samples = synth(1440);
const hz = M.makeHorizon(5, 0); hz.ty = new Array(hz.el.length).fill(0);
for (let i = 5; i < 20; i++) { hz.el[i] = 3 + i % 7 * 4; hz.ty[i] = i % 3; }
hz.el[40] = 90; hz.ty[40] = 2;                                                  // taller than the chart
const flat = M.makeHorizon(5, 0);

// ---- sky chart ----
const sky = (name, g, d0) => { const d = Object.assign({ features: PVW.featurePositions(d0.lat, d0.lst), loops: SKF.loops }, d0); const r = recorder(); SD.sky(r.ctx, g, d); snap('sky ' + name, r.calls); };
const base = { lat: 51.5, lst: 120, freq: 432, beam: 6, samples, i0: 0, i1: 720, cur: samples[200], horizon: hz, margin: 2, minEl: 3, sunKeep: 15, photo: null, labels: false };
const g1 = SD.geometry(900, 300), g2 = SD.geometry(500, 260);
sky('default', g1, base);
sky('narrow chart, other lst and site, no beam', g2, Object.assign({}, base, { lat: -33, lst: 310, beam: 0 }));
sky('north pole site', g1, Object.assign({}, base, { lat: 89, lst: 10 }));
sky('labels on', g1, Object.assign({}, base, { labels: true }));
sky('labels on, other time and site', g2, Object.assign({}, base, { labels: true, lat: 20, lst: 250 }));
sky('photo under the profile', g1, Object.assign({}, base, { photo: (c, rect) => c.rect(rect.x, rect.y, rect.w, rect.h) }));
sky('photo and labels', g1, Object.assign({}, base, { photo: c => c.rect(1, 2, 3, 4), labels: true }));
sky('flat profile and no margin', g1, Object.assign({}, base, { horizon: flat, margin: 0, minEl: 0 }));
sky('margin only', g1, Object.assign({}, base, { margin: 2, minEl: 0 }));
sky('min elevation only', g1, Object.assign({}, base, { margin: 0, minEl: 9 }));
sky('profile without types', g1, Object.assign({}, base, { horizon: { bin: 5, el: hz.el } }));
sky('second day', g1, Object.assign({}, base, { i0: 720, i1: 1440, cur: samples[900] }));
sky('short sample list', g1, Object.assign({}, base, { samples: samples.slice(0, 100), i0: 0, i1: 720, cur: samples[50] }));
for (const k of [0, 3, 11, 12, 20, 21, 30, 95, 150, 400, 500, 650]) sky('moon sample ' + k, g1, Object.assign({}, base, { cur: samples[k] }));
for (const [k, o] of Object.entries({ blocked: { state: 1, el: 10 }, sun: { state: 2, el: 10 }, down: { state: 0, el: -5 }, 'just below': { state: 0, el: -2.9 }, 'nearly down': { state: 3, el: -3 }, high: { state: 3, el: 80 }, 'sun low': { sunEl: -2.9 }, 'sun set': { sunEl: -3 }, 'sun high': { sunEl: 85 }, 'sun at 80': { sunEl: 80 }, 'sun wide': { sunEl: 79.9 } })) sky('marker ' + k, g1, Object.assign({}, base, { cur: Object.assign({}, samples[200], o) }));
// labels placed by hand: pixels are exact here (360 px across, so azimuth 100 is x = 138 and elevation 40 is y = 43)
const gx = SD.geometry(408, 105), mark = (az, el, short, o) => Object.assign({ f: { short, name: short, inMap: true }, az, el, cold: false }, o);
const hand = (name, features, loops) => sky(name, gx, Object.assign({}, base, { labels: true, features, loops: loops || [] }));
hand('label near the right edge: 290 degrees is x = 328', [mark(290, 30, 'abcd')]);
hand('label just past the right edge', [mark(291, 30, 'abcd')]);
hand('label just before the right edge', [mark(289, 30, 'abcd')]);
hand('touching labels, second to the right', [mark(100, 40, 'abcd'), mark(128, 40, 'abcd')]);
hand('touching labels, second to the left', [mark(100, 40, 'abcd'), mark(72, 40, 'abcd')]);
hand('touching labels, second below', [mark(100, 40, 'abcd'), mark(100, 26, 'abcd')]);
hand('touching labels, second above', [mark(100, 40, 'abcd'), mark(100, 54, 'abcd')]);
hand('overlapping labels, the second is left out', [mark(100, 40, 'abcd'), mark(105, 41, 'abcd')]);
hand('near but clear labels', [mark(100, 40, 'abcd'), mark(129, 40, 'abcd'), mark(100, 25, 'abcd')]);
hand('hot in the map, hot not in the map, cold', [mark(50, 30, 'hot'), mark(150, 30, 'odd', { f: { short: 'odd', name: 'odd', inMap: false } }), mark(250, 30, 'cold', { cold: true })]);
hand('left-placed label keeps its real box', [mark(300, 30, 'abcd'), mark(280, 30, 'abcd'), mark(262, 30, 'abcd'), mark(255, 30, 'a')]);
hand('loops: real catalogue', [], SKF.loops);
hand('loop: a small circle near the horizon, partly below it', [], [{ l: 0, b: 0, radius: 30 }, { l: 120, b: -40, radius: 25 }]);
sky('wide sun keep-out', g1, Object.assign({}, base, { sunKeep: 60 }));
sky('sun keep-out capped at half the chart', g1, Object.assign({}, base, { sunKeep: 60, cur: Object.assign({}, samples[200], { sunEl: 80 }) }));
sky('narrow sun keep-out', g1, Object.assign({}, base, { sunKeep: 3 }));

// ---- day detail ----
const detail = (name, w, h, d) => { const r = recorder(); DD.detail(r.ctx, w, h, d); snap('detail ' + name, r.calls); };
detail('first day with DX', 900, 230, { samples, i0: 0, cnt: 720, scrubFrac: 0.25, dxName: 'DL1ABC' });
detail('second day, no DX', 600, 200, { samples, i0: 720, cnt: 720, scrubFrac: 0.8, dxName: null });
detail('short day', 700, 230, { samples, i0: 100, cnt: 300, scrubFrac: 0, dxName: 'X' });
detail('scrub at end', 900, 230, { samples, i0: 0, cnt: 720, scrubFrac: 1, dxName: null });

// ---- timeline ----
const timeline = (name, w, d) => { const r = recorder(); DD.timeline(r.ctx, w, DD.timelineHeight(d.days), d); snap('timeline ' + name, r.calls); };
const tl = o => Object.assign({ samples, days: 2, cnt: 720, selDay: 1, scrubFrac: 0.3, nowFrac: 0.5, hasDx: true, dxMinEl: 0, dayLabel: d => 'Day ' + d }, o);
timeline('two days with DX', 900, tl({}));
timeline('first day selected, no DX', 640, tl({ selDay: 0, hasDx: false, scrubFrac: 0.9, nowFrac: 1.25 }));
timeline('DX minimum elevation', 900, tl({ dxMinEl: 10, nowFrac: -0.5 }));
timeline('now outside the period', 900, tl({ nowFrac: 2 }));
timeline('now on the last day', 900, tl({ nowFrac: 1.99 }));
timeline('one day', 500, tl({ days: 1, selDay: 0, nowFrac: 0.1 }));
timeline('cells exactly four pixels wide', 136, tl({ days: 2, cnt: 10, selDay: 0 }));
timeline('DX minimum 10', 900, tl({ dxMinEl: 10, selDay: 0 }));
timeline('mutual bar coloured by loss', 900, tl({ mutualCol: samples.map((s, i) => (s.mutual ? 'rgb(' + (i % 256) + ',0,0)' : null)) }));
snap('timeline height and frame', [DD.timelineHeight(1), DD.timelineHeight(14), DD.TL, SD.MAXEL, g1.X(90), g1.Y(30), g1.Az(200), g1.El(100)]);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All draw snapshot tests passed');
