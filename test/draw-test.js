// The sky chart, day-detail chart and timeline drawing: js/skydraw.js and js/daydraw.js, with a recording stand-in for the canvas.
// Run: node test/draw-test.js
const PVW = require('../js/planview.js'), SKF = require('../js/skyfeatures.js'), SD = require('../js/skydraw.js'), DD = require('../js/daydraw.js'), M = require('../js/model.js'), A = require('../js/astro.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const recorder = () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, k) => (k === 'measureText' ? s => ({ width: 6 * String(s).length }) : (...a) => { calls.push([k, ...a]); }), set: (_, k, v) => { calls.push(['set:' + k, v]); return true; } });
  return { ctx, calls, count: n => calls.filter(c => c[0] === n).length, texts: () => calls.filter(c => c[0] === 'fillText').map(c => c[1]), sets: (k) => calls.filter(c => c[0] === 'set:' + k).map(c => c[1]) };
};

const start = Date.UTC(2026, 11, 20), hz = M.makeHorizon(5, 0);
hz.el[10] = 20; hz.ty = new Array(hz.el.length).fill(0); hz.ty[10] = 2; hz.el[11] = 15; hz.ty[11] = 1; hz.el[12] = 8;
const me = { lat: 51.5, lon: -0.7, horizon: hz, margin: 2, minEl: 3, maxLoss: 3, beam: 0, season: 'auto', lossTable: {}, altKm: 0 };
const samples = M.analyze({ start, days: 2, stepMin: 2, me, dx: { lat: 50, lon: 9, minEl: 0 }, freq: 432, sunKeep: 15 });
const perDay = 720;

// ---- geometry ----
const g = SD.geometry(900, 300);
check('geometry: plot area and the maps between pixels and az/el', g.pw === 900 - 48 && g.ph === 300 - 30 && g.X(0) === g.ml && g.X(360) === g.ml + g.pw && g.Y(0) === g.mt + g.ph && g.Y(SD.MAXEL) === g.mt);
check('geometry: pixel to az/el is the inverse, clamped to the plot', Math.abs(g.Az(g.X(123)) - 123) < 1e-9 && Math.abs(g.El(g.Y(40)) - 40) < 1e-9 && g.Az(-50) === 0 && g.Az(5000) === 359.999 && g.El(-50) === SD.MAXEL && g.El(5000) === 0);

// ---- sky chart ----
function skyData(over) {
  const i0 = 0, cur = samples[300], lst = A.gmstDeg(A.julian(cur.t)) + me.lon;
  return Object.assign({ lat: me.lat, lst, freq: 432, beam: 0, samples, i0, i1: i0 + perDay, cur, horizon: hz, margin: 2, minEl: 3, sunKeep: 15, photo: null, labels: false, features: PVW.featurePositions(me.lat, lst), loops: SKF.loops }, over);
}
let r = recorder(); SD.sky(r.ctx, g, skyData());
check('sky: paints the background, the noise map and the frame', r.calls[0][0] === 'set:fillStyle' && r.count('fillRect') > 20 * 100 && r.count('strokeRect') === 1);
check('sky: labels the compass points and every 30 degrees of azimuth, and elevations', ['N', 'E', 'S', 'W', '30°', '330°', '0°', '15°', '75°'].every(x => r.texts().includes(x)));
check('sky: draws the obstruction outline (orange) and the margin line (dashed) when there is a margin', r.sets('strokeStyle').includes('#ff9a3c') && r.sets('strokeStyle').includes('#ff9a3c66'));
check('sky: obstruction tints by type: solid, deciduous and evergreen foliage', ['rgba(8,10,12,0.78)', 'rgba(70,120,40,0.62)', 'rgba(10,70,38,0.72)'].every(c => r.sets('fillStyle').includes(c)));
const up = samples.findIndex(s => s.el > 10 && s.state === 3), blocked = samples.findIndex(s => s.state === 1);
r = recorder(); SD.sky(r.ctx, g, skyData({ cur: samples[up] }));
check('sky: the Moon is a filled circle with an outline, and the Sun too when up', r.count('arc') >= 1 && r.sets('fillStyle').includes('#e9edf2'));
r = recorder(); SD.sky(r.ctx, g, skyData({ cur: samples[blocked] }));
check('sky: a blocked Moon gets a red cross', r.sets('strokeStyle').includes('#ef5b5b'));
r = recorder(); SD.sky(r.ctx, g, skyData({ cur: samples[up] }));
check('sky: a usable Moon has no red cross', !r.sets('strokeStyle').includes('#ef5b5b'));
r = recorder(); SD.sky(r.ctx, g, skyData({ margin: 0, minEl: 0 }));
check('sky: no margin line without a margin or minimum elevation', !r.sets('strokeStyle').includes('#ff9a3c66'));
r = recorder(); SD.sky(r.ctx, g, skyData({ photo: (c, rect) => c.rect(rect.x, rect.y, rect.w, rect.h) }));
check('sky: a scan photo is drawn clipped under the obstruction line, with the lighter tints', r.count('clip') >= 1 && r.sets('fillStyle').includes('rgba(8,10,12,0.22)') && r.sets('fillStyle').includes('rgba(90,160,40,0.26)') && r.sets('fillStyle').includes('rgba(10,90,40,0.30)') && r.calls.some(c => c[0] === 'rect' && c[3] === g.pw));
r = recorder(); SD.sky(r.ctx, g, skyData({ labels: true }));
check('sky: feature labels and radio loops when on', r.texts().some(t => /Cas|Cyg|Sun|bright|cold|Crab|Vir|Tau|Sgr/i.test(t)) && r.count('setLineDash') > 0);
const r2 = recorder(); SD.sky(r2.ctx, g, skyData({ labels: false }));
check('sky: labels add drawing', r.calls.length > r2.calls.length);
r = recorder(); SD.sky(r.ctx, g, skyData({ horizon: Object.assign({}, hz, { ty: undefined }) }));
check('sky: a profile without types is all solid', r.sets('fillStyle').includes('rgba(8,10,12,0.78)') && !r.sets('fillStyle').includes('rgba(70,120,40,0.62)'));
// a solid base under foliage: drawn over the foliage tint, in the solid tint, from the ground up to the base
const based = M.cloneHorizon(hz); based.sb = new Array(hz.el.length).fill(0); based.sb[11] = 6;
const baseRect = (rr, tintSet) => { const i = rr.calls.findIndex(c => c[0] === 'fillRect' && c[2] === g.Y(6)); return i < 0 ? null : { rect: rr.calls[i], fill: rr.calls.slice(0, i).reverse().find(c => c[0] === 'set:fillStyle')[1], tintSet }; };
r = recorder(); SD.sky(r.ctx, g, skyData({ horizon: based }));
let br = baseRect(r);
check('sky: a solid base is a rectangle from the ground to the base height over its direction, in the solid tint',
  !!br && br.rect[1] === g.X(55) && Math.abs(br.rect[3] - (g.X(60) - g.X(55) + 0.5)) < 1e-9 && br.rect[4] === g.Y(0) - g.Y(6) && br.fill === 'rgba(8,10,12,0.78)', JSON.stringify(br && br.rect));
r = recorder(); SD.sky(r.ctx, g, skyData({ horizon: based, photo: (c, rect) => c.rect(rect.x, rect.y, rect.w, rect.h) }));
br = baseRect(r);
check('sky: with a scan photo the base uses the lighter solid tint', !!br && br.fill === 'rgba(8,10,12,0.22)');
r = recorder(); SD.sky(r.ctx, g, skyData());
check('sky: no base rectangles without a base', baseRect(r) === null);
const night = samples.findIndex(s => s.sunEl < -10);
r = recorder(); SD.sky(r.ctx, g, skyData({ cur: samples[night] }));
check('sky: no Sun marker at night', !r.sets('fillStyle').includes('#ffd34d'));

// ---- day detail ----
r = recorder(); DD.detail(r.ctx, 900, 230, { samples, i0: 0, cnt: perDay, scrubFrac: 0.25, dxName: 'DL1ABC' });
check('detail: hour labels every 3 h, elevation labels, and the legend line with the DX name', ['00:00', '03:00', '21:00', '24:00', '0°', '75°'].every(x => r.texts().includes(x)) && r.texts().some(t => /blue = Moon at DL1ABC/.test(t)));
check('detail: ceiling, Sun (dashed), DX line and Moon segments, scrub line', r.count('fill') === 1 && r.sets('strokeStyle').includes('#ff9a3c') && r.sets('strokeStyle').includes(require('../js/planview.js').COL.dx) && r.count('stroke') > 20);
r = recorder(); DD.detail(r.ctx, 900, 230, { samples, i0: perDay, cnt: perDay, scrubFrac: 0.5, dxName: null });
check('detail: no DX line or DX text without a station', !r.sets('strokeStyle').includes(require('../js/planview.js').COL.dx) && r.texts().every(t => !/blue = Moon/.test(t)));
const lines = recorder(); DD.detail(lines.ctx, 900, 230, { samples, i0: 0, cnt: perDay, scrubFrac: 0, dxName: null });
check('detail: the scrub line is at the fraction through the day', lines.calls.some(c => c[0] === 'moveTo' && Math.abs(c[1] - 38) < 1e-9 && c[2] === 8));

// ---- timeline ----
const tl = (over) => Object.assign({ samples, days: 2, cnt: perDay, selDay: 1, scrubFrac: 0.3, nowFrac: 0.5, hasDx: true, dxMinEl: 0, dayLabel: d => 'Day ' + d }, over);
r = recorder(); DD.timeline(r.ctx, 900, DD.timelineHeight(2), tl());
check('timeline: hour header, a label per day and a row of cells per day', r.texts().includes('21') && r.texts().includes('Day 0') && r.texts().includes('Day 1') && r.count('fillRect') > 2 * perDay);
check('timeline: blocked Moon hatched, Sun in beam and graded cells, DX bars, selected row highlighted, now marker', r.sets('fillStyle').includes('#2a2220') && r.sets('fillStyle').includes('#1d2a3a') && r.sets('fillStyle').includes('#4aa8ff') && r.sets('strokeStyle').includes('#5b4a45'));
r = recorder(); DD.timeline(r.ctx, 900, DD.timelineHeight(2), tl({ hasDx: false, nowFrac: 5 }));
check('timeline: no DX bars without a station, no now marker outside the period', !r.sets('fillStyle').includes('#1a212b') && !r.sets('fillStyle').includes('#4aa8ff'));
const mi = samples.findIndex(s => s.mutual), mcol = samples.map((s, i) => (i === mi ? '#123456' : null));
r = recorder(); DD.timeline(r.ctx, 900, DD.timelineHeight(2), tl({ mutualCol: mcol }));
check('timeline: a mutual bar takes its colour from mutualCol, the others stay white', mi >= 0 && r.sets('fillStyle').includes('#123456') && r.sets('fillStyle').includes('#fff'));
r = recorder(); DD.timeline(r.ctx, 900, DD.timelineHeight(2), tl({ mutualCol: samples.map(() => '#654321') }));
check('timeline: mutualCol is only used for mutual samples', r.sets('fillStyle').filter(c => c === '#654321').length === samples.filter(s => s.mutual).length && r.sets('fillStyle').filter(c => c === '#fff').length === 1);
check('timeline: height grows with the days', DD.timelineHeight(14) - DD.timelineHeight(13) === DD.TL.rowH && DD.timelineHeight(0) === DD.TL.mt + 4);
check('timeline pick: day row and time of day', (() => { const p = DD.timelinePick(DD.TL.ml + 0.5 * (900 - DD.TL.ml - DD.TL.mr), DD.TL.mt + DD.TL.rowH * 1.5, 900, 3); return p.day === 1 && p.minutes === 720; })());
check('timeline pick: outside the rows is nothing; the edges are clamped', DD.timelinePick(100, 2, 900, 3) === null && DD.timelinePick(100, DD.TL.mt + 3 * DD.TL.rowH + 1, 900, 3) === null
  && DD.timelinePick(0, DD.TL.mt, 900, 3).minutes === 0 && DD.timelinePick(5000, DD.TL.mt, 900, 3).minutes === 1439);

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All draw tests passed');
