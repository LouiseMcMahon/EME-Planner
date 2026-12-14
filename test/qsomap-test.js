// The QSO map: js/qsomap.js (where a station could share the Moon with you, the map drawing, a click becoming a DX station, the wording).
// Run: node test/qsomap-test.js
const Q = require('../js/qsomap.js'), A = require('../js/astro.js'), AS = require('../js/appstate.js'), M = require('../js/model.js'), PV = require('../js/planview.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ': ' + extra : '')); };
const recorder = () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, k) => (...a) => { calls.push([k, ...a]); }, set: (_, k, v) => { calls.push(['set:' + k, v]); return true; } });
  return { ctx, calls, count: n => calls.filter(c => c[0] === n).length, of: n => calls.filter(c => c[0] === n), sets: k => calls.filter(c => c[0] === 'set:' + k).map(c => c[1]) };
};
// The DX test as written out by hand: apparent (refracted, sea level) elevation of the Moon from lat, lon at time t.
const appEl = (t, lat, lon) => { const jd = A.julian(t), el = A.topo(A.moonVec(jd), A.gmstDeg(jd), lat, lon).el; return el + A.refractionDeg(el, 0); };

// ---- coverage ----
const t0 = Date.UTC(2026, 11, 14, 3, 0), step = 2;
// 12 samples 2 minutes apart; usable at 0, 3 (not on the every-5 grid) and 5; 10 is blocked
const fake = Array.from({ length: 12 }, (_, i) => ({ t: t0 + i * step * 60000, state: [0, 3, 5].includes(i) ? 3 : i === 10 ? 1 : 0 }));
const cov = Q.coverage(fake, { stepMin: step, dxMinEl: 0, cell: 10, every: 5 });
check('coverage: grid size from the cell size', cov.cell === 10 && cov.cols === 36 && cov.rows === 18 && cov.mins.length === 36 * 18);
check('coverage: your usable minutes count only usable samples on the every-5 grid, each worth 10 minutes', cov.mine === 20, cov.mine);
const cellCentre = i => ({ lat: 90 - (Math.floor(i / 36) + 0.5) * 10, lon: -180 + (i % 36 + 0.5) * 10 });
const byHand = i => { const c = cellCentre(i); return [0, 5].reduce((m, k) => m + (appEl(fake[k].t, c.lat, c.lon) >= 0 ? 10 : 0), 0); };
check('coverage: every cell matches the elevation worked out by hand (row 0 is the north)', cov.mins.every((m, i) => m === byHand(i)));
check('coverage: some cells see the Moon both times, some once or never', [0, 10, 20].every(v => cov.mins.includes(v)));
check('coverage: defaults are 5-degree cells and every 5th sample', (() => { const c = Q.coverage(fake, { stepMin: step, dxMinEl: 0 }); return Q.CELL === 5 && Q.EVERY === 5 && c.cols === 72 && c.rows === 36 && c.mine === 20; })());
{
  // the DX minimum elevation is inclusive: exactly at it counts, a hair above it does not
  const one = [{ t: t0, state: 3 }], c0 = { lat: 90 - 5, lon: -180 + 5 }, need = appEl(t0, c0.lat, c0.lon);
  const at = Q.coverage(one, { stepMin: 2, dxMinEl: need, cell: 10, every: 1 }), above = Q.coverage(one, { stepMin: 2, dxMinEl: need + 1e-9, cell: 10, every: 1 });
  check('coverage: DX minimum elevation is inclusive', at.mins[0] === 2 && above.mins[0] === 0 && at.mine === 2, need);
  const hi = Q.coverage(one, { stepMin: 2, dxMinEl: 30, cell: 10, every: 1 }), lo = Q.coverage(one, { stepMin: 2, dxMinEl: -5, cell: 10, every: 1 });
  check('coverage: a higher DX minimum elevation leaves fewer cells', hi.mins.filter(Boolean).length < lo.mins.filter(Boolean).length);
}
check('coverage: no usable time, nothing anywhere', (() => { const c = Q.coverage(fake.map(s => ({ t: s.t, state: 1 })), { stepMin: 2, dxMinEl: 0, cell: 30 }); return c.mine === 0 && c.mins.every(m => m === 0); })());
{
  // A real fortnight from the planner: at your own spot the map shares all your usable time (no obstruction at the DX end, min elevation 0).
  const me = AS.meFor(AS.defaults(), 52, -1, M.makeHorizon(5, 0)), s = M.analyze({ start: Date.UTC(2026, 11, 13), days: 3, stepMin: 2, me, dx: null, freq: 432, sunKeep: 15 });
  const c = Q.coverage(s, { stepMin: 2, dxMinEl: 0 });
  check('coverage: at your own spot, all of your usable time is mutual', c.mine > 0 && Q.at(c, 52, -1) === c.mine, Q.at(c, 52, -1) + ' of ' + c.mine);
  check('coverage: the far side of the Earth gets none', Q.at(c, -52, 179) === 0);
}

// ---- key ----
check('key: DX min elevation, first time and which samples are usable', Q.key(fake, 3) === '3|' + t0 + '|100101000000' && Q.key([], 0) === '0|0|');

// ---- the cell under a point ----
{
  const c = { cell: 10, cols: 36, rows: 18, mins: Array.from({ length: 648 }, (_, i) => i) };
  check('at: row from the north, column from 180 W', Q.at(c, 85, -175) === 0 && Q.at(c, 85, -165) === 1 && Q.at(c, 75, -175) === 36 && Q.at(c, 80, -170) === 1 * 36 + 1);
  check('at: edges stay on the map', Q.at(c, 90, -180) === 0 && Q.at(c, -90, 180) === 647 && Q.at(c, 95, 0) === 18 && Q.at(c, -95, 0) === 17 * 36 + 18 && Q.at(c, 0, 200) === 9 * 36 + 35 && Q.at(c, 0, -200) === 9 * 36);
}

// ---- colours ----
check('shade: none is dark grey, the scale runs from dark blue-green to bright green', Q.shade(0, 100) === '#161c24' && Q.shade(undefined, 100) === '#161c24' && Q.shade(-1, 100) === '#161c24'
  && Q.shade(100, 100) === 'hsl(140,60%,52%)' && Q.shade(50, 100) === 'hsl(170,60%,34%)' && Q.shade(1, 100) === 'hsl(199,60%,16%)' && Q.shade(300, 100) === Q.shade(100, 100));

// ---- geometry ----
const g = Q.geometry(720, 360);
check('geometry: longitude across, latitude down', g.w === 720 && g.h === 360 && g.X(-180) === 0 && g.X(180) === 720 && g.X(0) === 360 && g.Y(90) === 0 && g.Y(-90) === 360 && g.Y(0) === 180);
check('geometry: back from pixels, kept on the map', g.Lon(360) === 0 && g.Lat(180) === 0 && g.Lon(0) === -180 && g.Lon(720) === 179.999 && g.Lon(-5) === -180 && g.Lat(0) === 90 && g.Lat(-5) === 90 && g.Lat(360) === -89.999 && g.Lat(400) === -89.999
  && Math.abs(g.Lon(g.X(12.3)) - 12.3) < 1e-9 && Math.abs(g.Lat(g.Y(-45.6)) + 45.6) < 1e-9);

// ---- drawing ----
{
  const c = { cell: 30, cols: 12, rows: 6, mine: 60, mins: Array.from({ length: 72 }, (_, i) => (i === 7 ? 60 : i === 40 ? 30 : 0)) };
  const r = recorder(), st = [{ name: 'DL1ABC', lat: 50, lon: 8 }, { name: 'W1XYZ', lat: 42, lon: -71 }];
  Q.draw(r.ctx, g, { cov: c, land: [[0, 0, 10, 0, 10, 10]], me: { lat: 52, lon: -1 }, stations: st, sel: 1 });
  const rects = r.of('fillRect');
  check('draw: one rectangle per cell, laid out row by row, slightly oversized to avoid seams', rects.length === 72 && rects[0].slice(1).join() === '0,0,60.5,60.5' && rects[7].slice(1).join() === '420,0,60.5,60.5' && rects[12].slice(1).join() === '0,60,60.5,60.5');
  const fills = r.sets('fillStyle');
  check('draw: cells are shaded by mutual time', fills[7] === Q.shade(60, 60) && fills[0] === Q.shade(0, 60) && fills[40] === Q.shade(30, 60) && fills.slice(0, 72).filter(f => f === Q.shade(30, 60)).length === 1);
  const texts = r.of('fillText').map(x => x[1]);
  check('draw: all 324 Maidenhead fields named, from AA to RR, and nothing else besides the 3 markers', texts.length === 324 + 3 && texts.filter(t => /^[A-R]{2}$/.test(t)).length === 324 && texts.includes('AA') && texts.includes('RR') && texts.includes('JO') && texts.includes('FN'));
  const aa = r.of('fillText').find(x => x[1] === 'AA'), jo = r.of('fillText').find(x => x[1] === 'JO'), ar = r.of('fillText').find(x => x[1] === 'AR');
  check('draw: field names at the bottom-left corner of their field', aa[2] === 2 && aa[3] === 358 && jo[2] === g.X(0) + 2 && jo[3] === g.Y(50) - 2 && ar[3] === g.Y(80) - 2);
  check('draw: field lines every 20 degrees of longitude and 10 of latitude', r.count('stroke') === 1 + 19 + 19 + 3 && r.of('moveTo').some(m => m[1] === g.X(-160) && m[2] === 0) && r.of('lineTo').some(m => m[1] === 720 && m[2] === g.Y(10)));
  check('draw: stations and you labelled, you drawn last', texts.slice(-3).join() === 'DL1ABC,W1XYZ,You');
  const arcs = r.of('arc');
  check('draw: markers where they belong; the selected station larger', arcs.length === 3 && arcs[0].slice(1, 4).join() === [g.X(8), g.Y(50), 4].join() && arcs[1][3] === 6 && arcs[2].slice(1, 4).join() === [g.X(-1), g.Y(52), 5].join()
    && arcs.every(a => a[4] === 0 && Math.abs(a[5] - 2 * Math.PI) < 1e-12));
  // the land outline: after the cells, before the field grid; every point joined and the ring closed, filled and outlined
  const i0 = r.calls.findIndex(x => x[0] === 'moveTo'), seq = r.calls.slice(i0, i0 + 6).map(x => x.join());
  check('draw: land ring traced point by point, closed, filled and stroked, after the cells', r.calls.findIndex(x => x[0] === 'fillRect' && x[1] === 660 && x[2] === 300) < i0
    && seq.join('|') === ['moveTo,360,180', 'lineTo,380,180', 'lineTo,380,160', 'closePath', 'fill', 'stroke'].join('|') && r.calls[i0 - 1][0] === 'beginPath' && r.count('closePath') === 1, seq.join('|'));
  {
    const r2 = recorder(); Q.land(r2.ctx, g, [[0, 0, 10, 0, 10, 10, 20, 20], [5, 5, 6, 6]]);
    check('land: one path per ring, each with all its points', r2.count('beginPath') === 2 && r2.count('moveTo') === 2 && r2.count('lineTo') === 4 && r2.count('fill') === 2 && r2.of('lineTo')[2].slice(1).join() === [g.X(20), g.Y(20)].join() && r2.of('moveTo')[1].slice(1).join() === [g.X(5), g.Y(5)].join());
  }
  const lbl = r.of('fillText').find(x => x[1] === 'W1XYZ');
  check('draw: label to the right of the marker', lbl[2] === g.X(-71) + 9 && lbl[3] === g.Y(42) + 4);
  check('draw: colours of you, stations and the selected ring', fills.includes(PV.COL.sun) && fills.includes(PV.COL.dx) && r.sets('strokeStyle').includes('#ffffff') && r.sets('strokeStyle').filter(x => x === '#0b0f14').length === 2);
  check('draw: styles set', r.sets('font').includes('10px system-ui') && r.sets('font').includes('11px system-ui') && r.sets('lineWidth').join() === '1,1,2,2,2' && r.sets('textAlign').every(x => x === 'left')
    && r.sets('strokeStyle')[0] === '#dce6f0b0' && r.sets('strokeStyle')[1] === '#ffffff14' && fills[72] === '#ffffff17' && fills.includes('#ffffff38') && fills.includes('#e6edf3'));
}

{
  // labels near the right-hand edge (past 60 px from it: longitude 150 on a 720-pixel map) go to the left of the marker
  const c = { cell: 90, cols: 4, rows: 2, mine: 0, mins: new Array(8).fill(0) }, r = recorder();
  Q.draw(r.ctx, g, { cov: c, me: { lat: 0, lon: 150.5 }, stations: [{ name: 'EDGE', lat: 0, lon: 150 }], sel: -1, land: [] });
  const t = r.of('fillText').filter(x => x[1] === 'EDGE' || x[1] === 'You');
  check('draw: a label at the edge limit stays right of its marker, past it goes left', t[0][2] === 660 + 7 && t[1][2] === g.X(150.5) - 8 && r.sets('textAlign').slice(-2).join() === 'left,right');
}

// ---- a click becomes the DX station ----
{
  const S = AS.defaults(); AS.stations.add(S, 'dl1abc', { lat: 50, lon: 8 }, 'manual');
  Q.place(S, 40.7, -74.0);
  check('place: adds a station named by its locator, selected, marked as from the map', S.stations.length === 2 && S.stations[1].name === 'FN30AQ' && S.stations[1].src === 'map' && S.dxSel === 1 && S.stations[1].lat === 40.7);
  Q.place(S, -33.9, 151.2);
  check('place: a second click replaces the first map station and keeps yours', S.stations.length === 2 && S.stations[0].name === 'DL1ABC' && S.stations[1].name === M.latLonToLoc(-33.9, 151.2).toUpperCase() && S.dxSel === 1);
  const S0 = AS.defaults(); Q.place(S0, 1, 1); Q.place(S0, 2, 2);
  check('place: a map station first in the list is replaced too', S0.stations.length === 1 && S0.stations[0].lat === 2 && S0.dxSel === 0);
  S.stations.unshift({ name: 'X', lat: 0, lon: 0, src: 'qrz' }); S.dxSel = 2; Q.place(S, 10, 10);
  check('place: the map station is found wherever it is', S.stations.length === 3 && S.stations.filter(s => s.src === 'map').length === 1 && S.stations[2].lat === 10 && S.dxSel === 2);
}

// ---- wording ----
{
  const c = { cell: 10, cols: 36, rows: 18, mine: 600, mins: new Array(648).fill(0) }; c.mins[Math.floor((90 - 52) / 10) * 36 + Math.floor(179 / 10)] = 150;
  check('readout: locator, rounded position, hours and share', Q.readout(c, 52.4, -0.6, 14) === 'IO92 (52°, -1°): about 2h30 mutual in the next 14 days (25% of your usable time). Click to plan a sked.', Q.readout(c, 52.4, -0.6, 14));
  check('readout: nothing shared', Q.readout(c, -40, 100, 7) === 'OF00 (-40°, 100°): no mutual Moon time in the next 7 days', Q.readout(c, -40, 100, 7));
  check('summary: with usable time', Q.summary(c, 14, 5) === 'Your usable Moon time in the next 14 days: about 10h00. Brighter = more of it shared with a station there, assuming it can see the Moon from 5° up (DX min elevation) and has a clear horizon. Click anywhere to plan a sked with that spot.');
  check('summary: none', Q.summary({ mine: 0 }, 3, 0) === 'You have no usable Moon time in the next 3 days, so no one can work you by EME in that period.');
}

// ---- the land outlines shipped with the page (js/worldmap-data.js, built by tools/build-worldmap.js from Natural Earth) ----
{
  const W = require('../js/worldmap-data.js');
  const inside = (lon, lat) => W.rings.some(r => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { if ((r[i + 1] > lat) !== (r[j + 1] > lat) && lon < (r[j] - r[i]) * (lat - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; } return c; });
  check('land data: 127 rings of lon, lat pairs, all on the globe', W.rings.length === 127 && W.rings.every(r => r.length % 2 === 0 && r.length >= 6 && r.every((v, i) => Math.abs(v) <= (i % 2 ? 90 : 180))) && /Natural Earth/.test(W.source));
  check('land data: cities are on land, mid-ocean points are not', [[-0.1, 51.5], [-74, 40.7], [151.2, -33.9], [139.7, 35.7], [-43.2, -22.9], [28, -26], [37.6, 55.8]].every(p => inside(p[0], p[1]))
    && [[-30, 30], [-140, 0], [80, -30], [-150, 40], [0, 0]].every(p => !inside(p[0], p[1])));
}

// ---- one projection for every layer: shading cells, coastlines, Maidenhead grid and the click read-back ----
{
  const W = require('../js/worldmap-data.js'), G = Q.geometry(937, 468.5), cov = { cell: 5, cols: 72, rows: 36, mine: 1, mins: Array.from({ length: 72 * 36 }, (_, i) => i) };
  const r = recorder(); Q.draw(r.ctx, G, { cov, land: W.rings, me: { lat: 0, lon: 0 }, stations: [], sel: -1 });
  const near = (a, b) => Math.abs(a - b) < 1e-9, rects = r.of('fillRect').slice(0, 72 * 36);
  // every cell edge is where the projection puts that latitude and longitude
  check('projection: each shading cell spans exactly its 5-degree square', rects.every((x, i) => near(x[1], G.X(-180 + (i % 72) * 5)) && near(x[2], G.Y(90 - Math.floor(i / 72) * 5))
    && near(x[3], G.X(5) - G.X(0) + 0.5) && near(x[4], G.Y(0) - G.Y(5) + 0.5)));
  // every Maidenhead field line lies on a cell edge
  const xs = new Set(rects.map(x => x[1].toFixed(6))), ys = new Set(rects.map(x => x[2].toFixed(6)));
  const vLines = r.of('moveTo').filter(m => m[2] === 0).map(m => m[1]), hLines = r.of('moveTo').filter(m => m[1] === 0 && m[2] !== 0).map(m => m[2]);
  check('projection: field lines fall on cell edges', vLines.length >= 18 && vLines.filter(x => x < 937).every(x => xs.has(x.toFixed(6))) && hLines.filter(y => y < 468.5).every(y => ys.has(y.toFixed(6))));
  // every coastline point: drawn where the projection says, read back by a click to the same square, field label and shading cell
  const pts = W.rings.flatMap(rg => rg.filter((_, i) => i % 2 === 0).map((lon, i) => [lon, rg[2 * i + 1]])).filter(([lon, lat]) => lon > -180 && lon < 180 && lat > -90 && lat < 90);
  const field = (x, y) => 'ABCDEFGHIJKLMNOPQR'[Math.floor(x / (937 / 18))] + 'ABCDEFGHIJKLMNOPQR'[Math.floor((468.5 - y) / (468.5 / 18))];
  const bad = pts.filter(([lon, lat]) => {
    const x = G.X(lon), y = G.Y(lat), back = { lon: G.Lon(x), lat: G.Lat(y) }, loc = M.latLonToLoc(lat, lon).toUpperCase();
    const cell = rects.find(c => x >= c[1] && x < c[1] + c[3] - 0.5 && y >= c[2] && y < c[2] + c[4] - 0.5), drawn = cell && cov.mins[rects.indexOf(cell)];
    // a point exactly on a 5-degree line belongs to either neighbour within floating-point error, so only the read-back is checked there
    const onEdge = Math.abs(lon / 5 - Math.round(lon / 5)) < 1e-9 || Math.abs(lat / 5 - Math.round(lat / 5)) < 1e-9;
    return !(near(back.lon, lon) && near(back.lat, lat) && (onEdge || (field(x, y) === loc.slice(0, 2) && drawn === Q.at(cov, back.lat, back.lon))));
  });
  check('projection: ' + pts.length + ' coastline points read back where they were drawn, in the field label and shading cell drawn there', pts.length > 4000 && bad.length === 0, bad.slice(0, 3).join(' | '));
}

// ---- the colour key ----
{
  const h = Q.legendHtml(600), swatches = h.match(/<i style="background:[^"]*"><\/i>[^<]*/g) || [];
  check('key: nothing without usable time', Q.legendHtml(0) === '' && Q.legendHtml(NaN) === '');
  check('key: shares are 10, 25, 50, 75 and 100 per cent', JSON.stringify(Q.SHARES) === '[0.1,0.25,0.5,0.75,1]');
  check('key: one swatch per shade, in the same colours the cells use', [0, ...Q.SHARES].every((f, i) => swatches[i].startsWith('<i style="background:' + Q.shade(f * 600, 600) + '"></i>')), swatches.slice(0, 6).join(' | '));
  check('key: shade wording', ['no mutual Moon time', 'about 10%', 'about 25%', 'about 50%', 'about 75%', 'all of it (100%)'].every((t, i) => swatches[i].endsWith('</i>' + t)));
  check('key: markers use the colours of the markers drawn', h.includes('background:' + PV.COL.sun + ';border-radius:50%"></i>You') && h.includes('background:' + PV.COL.dx + ';border-radius:50%"></i>a DX station in your list')
    && h.includes('border:2px solid #fff') && h.includes('the selected DX station') && h.includes('land') && h.includes('Maidenhead fields'));
  const sw = (c, l) => '<span><i style="background:' + c + '"></i>' + l + '</span>', cells = [sw(Q.shade(0, 600), 'no mutual Moon time')]
    .concat(Q.SHARES.map(f => sw(Q.shade(f * 600, 600), f === 1 ? 'all of it (100%)' : 'about ' + Math.round(f * 100) + '%')));
  check('key: the shades sit together in one row, no separators', h.includes('<div class="legend">' + cells.join('') + '</div>'));
  check('key: the marker row opens its own row and lists the markers in order', h.includes('</div><div class="legend">' + sw(PV.COL.sun + ';border-radius:50%', 'You')
    + sw(PV.COL.dx + ';border-radius:50%', 'a DX station in your list') + sw(PV.COL.dx + ';border-radius:50%;border:2px solid #fff;box-sizing:border-box', 'the selected DX station')));
  check('key: ends with the land swatch and the Maidenhead note', h.endsWith(sw('#ffffff17;border:1px solid #dce6f0b0;box-sizing:border-box', 'land') + '<span>faint lines = Maidenhead fields (two letters)</span></div>'));
  check('key: explains what the colour means', h.includes('share of <b>your</b> usable Moon time'));
}

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All qsomap tests passed');
