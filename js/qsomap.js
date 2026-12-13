/* QSO map: where on Earth another station could see the Moon at the same time as you can use it, over the planner's period.
 * For each of your own usable moments (Moon clear of your obstructions and the Sun), it works out the Moon's elevation from every cell of a
 * world grid and adds up the time it is above the DX minimum elevation. It also draws the map onto a 2D context handed in by the page
 * (js/app.js), turns a click into a DX station for the sked planner, and writes the map's wording. No page globals. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const need = (name, file) => ((typeof module !== 'undefined' && module.exports) ? require('./' + file + '.js') : root[name]);
  // Stryker disable next-line StringLiteral: the global names are only used in the browser; a wrong file name fails every test
  const A = need('Astro', 'astro'), Lc = need('Locator', 'locator'), AS = need('AppState', 'appstate'), PV = need('PlanView', 'planview');
  const CELL = 5, EVERY = 5;   // grid cell in degrees; use every 5th planner sample (10 minutes at the planner's 2-minute step)
  const FIELDS = 'ABCDEFGHIJKLMNOPQR';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // The DX station's elevation test at one grid cell: apparent (refracted, sea level) elevation, as Model.analyze does for a DX station.
  const dxSees = (mv, gm, lat, lon, minEl) => { const el = A.topo(mv, gm, lat, lon).el; return el + A.refractionDeg(el, 0) >= minEl; };
  function addMoment(cov, t, per, minEl) {
    const jd = A.julian(t), gm = A.gmstDeg(jd), mv = A.moonVec(jd);
    for (let r = 0; r < cov.rows; r++) {
      // Stryker disable next-line UnaryOperator: -180 and +180 degrees are the same meridian, so the cell centres do not move
      for (let c = 0; c < cov.cols; c++) if (dxSees(mv, gm, 90 - (r + 0.5) * cov.cell, -180 + (c + 0.5) * cov.cell, minEl)) cov.mins[r * cov.cols + c] += per;
    }
  }
  // samples: Model.analyze output; o = { stepMin, dxMinEl, cell, every }. Returns { cell, cols, rows, mins (mutual minutes per cell, row 0 at the north), mine (your usable minutes) }.
  function coverage(samples, o) {
    const cell = o.cell || CELL, every = o.every || EVERY, per = o.stepMin * every;
    const cov = { cell, cols: Math.round(360 / cell), rows: Math.round(180 / cell), mine: 0 };
    cov.mins = new Array(cov.cols * cov.rows).fill(0);
    for (let i = 0; i < samples.length; i += every) {
      if (samples[i].state !== 3) continue;
      cov.mine += per; addMoment(cov, samples[i].t, per, o.dxMinEl);
    }
    return cov;
  }
  // What the map depends on, so the page only recomputes it when one of these changes.
  const key = (samples, dxMinEl) => dxMinEl + '|' + (samples.length && samples[0].t) + '|' + samples.map(s => (s.state === 3 ? 1 : 0)).join('');

  // Mutual minutes at a point (the cell it falls in).
  function at(cov, lat, lon) {
    const r = clamp(Math.floor((90 - lat) / cov.cell), 0, cov.rows - 1), c = clamp(Math.floor((lon + 180) / cov.cell), 0, cov.cols - 1);
    return cov.mins[r * cov.cols + c];
  }
  // Cell colour: dark when there is no mutual time, brighter green the larger the share of your own usable time.
  function shade(mins, mine) {
    if (!(mins > 0)) return '#161c24';
    const f = clamp(mins / mine, 0, 1);
    return 'hsl(' + Math.round(200 - 60 * f) + ',60%,' + Math.round(16 + 36 * f) + '%)';
  }

  // The colour key under the map: the shades at a few shares of your usable time (the same shade() the cells use), then what the markers mean.
  const SHARES = [0.1, 0.25, 0.5, 0.75, 1];
  const swatch = (color, label, extra) => '<span><i style="background:' + color + (extra || '') + '"></i>' + label + '</span>';
  function legendHtml(mine) {
    if (!(mine > 0)) return '';
    const shades = [swatch(shade(0, mine), 'no mutual Moon time')].concat(SHARES.map(f => swatch(shade(f * mine, mine), f === 1 ? 'all of it (100%)' : 'about ' + Math.round(f * 100) + '%'))).join('');
    const round = ';border-radius:50%';
    return '<div class="hint" style="margin:6px 0 0">Colour = the share of <b>your</b> usable Moon time that a station in that square would also have the Moon up:</div>'
      + '<div class="legend">' + shades + '</div>'
      + '<div class="legend">' + swatch(PV.COL.sun, 'You', round) + swatch(PV.COL.dx, 'a DX station in your list', round) + swatch(PV.COL.dx, 'the selected DX station', round + ';border:2px solid #fff;box-sizing:border-box')
      + swatch('#ffffff17', 'land', ';border:1px solid #dce6f0b0;box-sizing:border-box') + '<span>faint lines = Maidenhead fields (two letters)</span></div>';
  }

  // Equirectangular frame: longitude -180..180 across, latitude 90..-90 down; and back from pixels.
  function geometry(w, h) {
    return { w, h, X: lon => (lon + 180) / 360 * w, Y: lat => (90 - lat) / 180 * h,
      Lon: x => clamp(x / w * 360 - 180, -180, 179.999), Lat: y => clamp(90 - y / h * 180, -89.999, 90) };
  }
  // Maidenhead fields (20 x 10 degrees) as grid lines with their two-letter names.
  function fields(ctx, g) {
    ctx.strokeStyle = '#ffffff14'; ctx.lineWidth = 1; ctx.fillStyle = '#ffffff38'; ctx.font = '10px system-ui'; ctx.textAlign = 'left';
    for (let lon = -180; lon <= 180; lon += 20) { ctx.beginPath(); ctx.moveTo(g.X(lon), 0); ctx.lineTo(g.X(lon), g.h); ctx.stroke(); }
    for (let lat = -90; lat <= 90; lat += 10) { ctx.beginPath(); ctx.moveTo(0, g.Y(lat)); ctx.lineTo(g.w, g.Y(lat)); ctx.stroke(); }
    for (let i = 0; i < 18; i++) for (let j = 0; j < 18; j++) ctx.fillText(FIELDS[i] + FIELDS[j], g.X(-180 + i * 20) + 2, g.Y(-90 + j * 10) - 2);
  }
  // Land outlines (rings = WorldMapData.rings: flat lon, lat lists), a light line with a faint fill so the shading still shows through.
  function land(ctx, g, rings) {
    ctx.fillStyle = '#ffffff17'; ctx.strokeStyle = '#dce6f0b0'; ctx.lineWidth = 1;
    for (const r of rings) {
      ctx.beginPath(); ctx.moveTo(g.X(r[0]), g.Y(r[1]));
      for (let i = 2; i < r.length; i += 2) ctx.lineTo(g.X(r[i]), g.Y(r[i + 1]));
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  function marker(ctx, g, p, style) {
    ctx.fillStyle = style.fill; ctx.strokeStyle = style.ring; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(g.X(p.lon), g.Y(p.lat), style.r, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    // the name goes to the right of the marker, or to its left near the right-hand edge so it is not cut off
    const x = g.X(p.lon), left = x > g.w - 60;
    ctx.fillStyle = '#e6edf3'; ctx.font = '11px system-ui'; ctx.textAlign = left ? 'right' : 'left'; ctx.fillText(p.name, left ? x - style.r - 3 : x + style.r + 3, g.Y(p.lat) + 4);
  }
  // d = { cov, land (outline rings), me: { lat, lon }, stations: [{ name, lat, lon }], sel (index of the selected station or -1) }
  function draw(ctx, g, d) {
    // every layer (cells, coastlines, Maidenhead grid, markers, and the click read-back) goes through the same g.X / g.Y projection
    const cov = d.cov, k = cov.cell, cw = g.X(k) - g.X(0), ch = g.Y(0) - g.Y(k);
    for (let r = 0; r < cov.rows; r++) {
      for (let c = 0; c < cov.cols; c++) { ctx.fillStyle = shade(cov.mins[r * cov.cols + c], cov.mine); ctx.fillRect(g.X(-180 + c * k), g.Y(90 - r * k), cw + 0.5, ch + 0.5); }
    }
    land(ctx, g, d.land); fields(ctx, g);
    d.stations.forEach((s, i) => marker(ctx, g, s, i === d.sel ? { fill: PV.COL.dx, ring: '#ffffff', r: 6 } : { fill: PV.COL.dx, ring: '#0b0f14', r: 4 }));
    marker(ctx, g, { lat: d.me.lat, lon: d.me.lon, name: 'You' }, { fill: PV.COL.sun, ring: '#0b0f14', r: 5 });
  }

  // A click on the map becomes the sked planner's DX station, named by its 6-character locator; it replaces the last station picked on the map.
  function place(S, lat, lon) {
    const i = S.stations.findIndex(s => s.src === 'map');
    if (i >= 0) AS.stations.remove(S, i);
    AS.stations.add(S, Lc.latLonToLoc(lat, lon), { lat, lon }, 'map');
  }
  const hours = mins => PV.fmtDur(mins * 60000);
  // The read-out for the point under the pointer.
  function readout(cov, lat, lon, days) {
    const m = at(cov, lat, lon), where = Lc.latLonToLoc(lat, lon).slice(0, 4) + ' (' + lat.toFixed(0) + '°, ' + lon.toFixed(0) + '°)';
    if (!(m > 0)) return where + ': no mutual Moon time in the next ' + days + ' days';
    return where + ': about ' + hours(m) + ' mutual in the next ' + days + ' days (' + Math.round(100 * m / cov.mine) + '% of your usable time). Click to plan a sked.';
  }
  // The line under the map.
  function summary(cov, days, dxMinEl) {
    if (!cov.mine) return 'You have no usable Moon time in the next ' + days + ' days, so no one can work you by EME in that period.';
    return 'Your usable Moon time in the next ' + days + ' days: about ' + hours(cov.mine) + '. Brighter = more of it shared with a station there, assuming it can see the Moon from '
      + dxMinEl + '° up (DX min elevation) and has a clear horizon. Click anywhere to plan a sked with that spot.';
  }

  const api = { CELL, EVERY, coverage, key, at, shade, SHARES, legendHtml, geometry, land, fields, draw, place, readout, summary };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QsoMap = api;
})(globalThis);   // globalThis is window in a browser
