/* Draws the planner's sky chart (noise map, galactic plane, Sun and Moon tracks, obstructions, labels) onto a 2D canvas context that the caller
 * hands in. It touches no page globals: the page script (js/app.js) sizes the canvas, gathers the data and calls sky(); tests can pass a
 * recording stand-in for the context. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: the global name is only looked up in the browser; in Node the require path decides
  const need = (name, file) => ((typeof module !== 'undefined' && module.exports) ? require('./' + file + '.js') : root[name]);
  // Stryker disable next-line StringLiteral: as above
  const A = need('Astro', 'astro'), M = need('Model', 'model'), PV = need('PlanView', 'planview');
  const { COL, heatColor, stateColor } = PV;
  const MAXEL = 75;   // sky chart top, degrees
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // The chart's frame: margins, plot size and the maps between azimuth/elevation and pixels (X, Y) and back (Az, El).
  function geometry(w, h) {
    const g = { ml: 38, mr: 10, mt: 8, mb: 22, w, h };
    g.pw = w - g.ml - g.mr; g.ph = h - g.mt - g.mb;
    g.X = az => g.ml + az / 360 * g.pw; g.Y = el => g.mt + g.ph * (1 - el / MAXEL);
    g.Az = x => clamp((x - g.ml) / g.pw * 360, 0, 359.999); g.El = y => clamp((1 - (y - g.mt) / g.ph) * MAXEL, 0, MAXEL);
    return g;
  }
  // Sky noise against cold sky, in cells of 3 x 2.5 degrees.
  function heatMap(ctx, g, d) {
    const caz = 3, cel = 2.5;
    for (let az = 0; az < 360; az += caz) for (let el = 0; el < MAXEL; el += cel) {
      const eq = A.horizToEq(az + caz / 2, el + cel / 2, d.lat, d.lst), gal = A.eqToGal(eq.ra, eq.dec);
      ctx.fillStyle = heatColor(M.skyRatio(gal.l, gal.b, d.freq, d.beam));
      ctx.fillRect(g.X(az), g.Y(el + cel), g.pw * caz / 360 + 1, g.ph * cel / MAXEL + 1);
    }
  }
  function grid(ctx, g) {
    ctx.strokeStyle = '#ffffff22'; ctx.fillStyle = '#8b97a6'; ctx.font = '11px system-ui'; ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    for (let az = 0; az <= 360; az += 30) {
      ctx.beginPath(); ctx.moveTo(g.X(az), g.mt); ctx.lineTo(g.X(az), g.mt + g.ph); ctx.stroke();
      const lbl = { 0: 'N', 90: 'E', 180: 'S', 270: 'W', 360: 'N' }[az];
      ctx.fillText(lbl || az + '°', g.X(az), g.h - 7);
    }
    ctx.textAlign = 'right';
    for (let el = 0; el <= MAXEL; el += 15) {
      ctx.beginPath(); ctx.moveTo(g.ml, g.Y(el)); ctx.lineTo(g.ml + g.pw, g.Y(el)); ctx.stroke();
      ctx.fillText(el + '°', g.ml - 5, g.Y(el) + 4);
    }
  }
  // The galactic plane (dashed) and the galactic centre, where they are in the sky at the scrubbed time.
  function galacticPlane(ctx, g, d) {
    ctx.strokeStyle = '#ff7ad9'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
    let prev = null; ctx.beginPath();
    for (let l = 0; l <= 360; l += 2) {
      const eq = A.galToEq(l, 0), p = A.eqToHoriz(eq.ra, eq.dec, d.lat, d.lst);
      // Stryker disable next-line EqualityOperator: a computed elevation is never exactly -1
      if (p.el < -1) { prev = null; continue; }
      const x = g.X(p.az), y = g.Y(Math.max(0, p.el));
      // Stryker disable next-line EqualityOperator: a computed jump is never exactly half the chart
      if (prev && Math.abs(x - prev.x) < g.pw / 2) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      prev = { x, y };
    }
    ctx.stroke(); ctx.setLineDash([]);
    const gc = A.galToEq(0, 0), gcp = A.eqToHoriz(gc.ra, gc.dec, d.lat, d.lst);
    // Stryker disable next-line EqualityOperator: a computed elevation is never exactly 0
    if (gcp.el <= 0) return;
    ctx.fillStyle = '#ff7ad9'; ctx.textAlign = 'center';
    ctx.beginPath(); ctx.arc(g.X(gcp.az), g.Y(gcp.el), 5, 0, 7); ctx.fill();
    ctx.fillText('Gal. centre', g.X(gcp.az), g.Y(gcp.el) - 9);
  }
  // Where the Sun or the Moon is (azimuth, elevation) in a sample.
  const SUN = s => ({ az: s.sunAz, el: s.sunEl }), MOON = s => ({ az: s.az, el: s.el });
  // The track of the Sun or Moon (bodyPos gives its position in a sample) over the selected day, a short line per sample coloured by colorFn.
  function track(ctx, g, d, bodyPos, colorFn, width) {
    for (let i = d.i0; i < d.i1 - 1 && i < d.samples.length - 1; i++) {
      const a = d.samples[i], b = d.samples[i + 1];
      const p = bodyPos(a), q = bodyPos(b);
      if (p.el < 0 || q.el < 0 || Math.abs(p.az - q.az) > 90) continue;
      ctx.strokeStyle = colorFn(a); ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(g.X(p.az), g.Y(p.el)); ctx.lineTo(g.X(q.az), g.Y(q.el)); ctx.stroke();
    }
  }
  // Tint over an obstructed bin: lighter over the scan photo so the picture shows through but solid and foliage still differ.
  function tint(ty, showPh) {
    if (showPh) return ty === 2 ? 'rgba(10,90,40,0.30)' : ty === 1 ? 'rgba(90,160,40,0.26)' : 'rgba(8,10,12,0.22)';
    return ty === 2 ? 'rgba(10,70,38,0.72)' : ty === 1 ? 'rgba(70,120,40,0.62)' : 'rgba(8,10,12,0.78)';
  }
  // The scan photo, cropped to the part below the obstruction line; the sky above stays as the normal noise map.
  function photoUnder(ctx, g, hz, photo) {
    ctx.save(); ctx.beginPath();
    hz.el.forEach((e, i) => {
      if (e > 0) ctx.rect(g.X(i * hz.bin), g.Y(Math.min(e, MAXEL)), g.X((i + 1) * hz.bin) - g.X(i * hz.bin) + 0.5, g.Y(0) - g.Y(Math.min(e, MAXEL)));
    });
    ctx.clip(); photo(ctx, { x: g.ml, y: g.mt, w: g.pw, h: g.ph }); ctx.restore();
  }
  // A stepped line along the profile (bin edges), the height of each bin from heightOf(i).
  function steppedLine(ctx, g, hz, heightOf) {
    ctx.beginPath();
    for (let i = 0; i < hz.el.length; i++) {
      const y = g.Y(heightOf(i)), x0 = g.X(i * hz.bin), x1 = g.X((i + 1) * hz.bin);
      if (i === 0) ctx.moveTo(x0, y); else ctx.lineTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.stroke();
  }
  // Obstruction mask (over the sky, under the Moon so you can see the blocked part of its track), its outline and the margin line.
  function obstructions(ctx, g, d) {
    const hz = d.horizon;
    if (d.photo) photoUnder(ctx, g, hz, d.photo);
    for (let i = 0; i < hz.el.length; i++) {
      const e = hz.el[i]; if (e <= 0) continue;
      const x0 = g.X(i * hz.bin), x1 = g.X((i + 1) * hz.bin);
      ctx.fillStyle = tint(hz.ty ? hz.ty[i] : 0, !!d.photo);
      ctx.fillRect(x0, g.Y(e), x1 - x0 + 0.5, g.Y(0) - g.Y(e));
      const b = hz.sb ? hz.sb[i] : 0;   // solid base under foliage, drawn in the solid colour
      if (b > 0) { ctx.fillStyle = tint(0, !!d.photo); ctx.fillRect(x0, g.Y(b), x1 - x0 + 0.5, g.Y(0) - g.Y(b)); }
    }
    ctx.strokeStyle = '#ff9a3c'; ctx.lineWidth = 2; steppedLine(ctx, g, hz, i => hz.el[i]);
    if (!(d.margin > 0 || d.minEl > 0)) return;
    ctx.strokeStyle = '#ff9a3c66'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
    steppedLine(ctx, g, hz, i => Math.max(hz.el[i] + d.margin, d.minEl)); ctx.setLineDash([]);
  }
  // The Sun (with its keep-out ellipse) and the Moon (crossed out when blocked) at the scrubbed time.
  function markers(ctx, g, d) {
    const cur = d.cur;
    if (cur.sunEl > -3) {
      const x = g.X(cur.sunAz), y = g.Y(Math.max(0, cur.sunEl));
      ctx.strokeStyle = '#ffd34d99'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(x, y, Math.min(g.pw / 2, d.sunKeep / Math.max(0.2, Math.cos(clamp(cur.sunEl, 0, 80) * Math.PI / 180)) * g.pw / 360),
        d.sunKeep * g.ph / MAXEL, 0, 0, 7); ctx.stroke();
      ctx.fillStyle = COL.sun; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill();
    }
    if (cur.el <= -3) return;
    const x = g.X(cur.az), y = g.Y(Math.max(0, cur.el));
    ctx.fillStyle = '#e9edf2'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.fill(); ctx.stroke();
    if (cur.state !== 1) return;
    ctx.strokeStyle = '#ef5b5b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 6, y - 6);
    ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
  }
  // One named hot source or cold patch: a dot (hot) or diamond (cold) with its label, unless the label would sit on one already drawn.
  function featureMark(ctx, g, p, boxes) {
    const x = g.X(p.az), y = g.Y(p.el), left = x > g.ml + g.pw - 70, w = ctx.measureText(p.f.short).width, tx = left ? x - 8 - w : x + 8;
    const box = { x0: tx - 2, x1: tx + w + 2, y0: y - 7, y1: y + 7 };
    if (boxes.some(b => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) return;
    boxes.push(box);
    ctx.lineWidth = 2; ctx.strokeStyle = '#0b0e13'; ctx.fillStyle = p.cold ? '#7fe0ff' : '#ffb347';
    ctx.beginPath(); if (p.cold) { ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 5); ctx.lineTo(x - 5, y); ctx.closePath(); } else ctx.arc(x, y, 4, 0, 7);
    if (!p.cold && !p.f.inMap) { ctx.stroke(); ctx.lineWidth = 1.6; ctx.strokeStyle = '#ffb347'; ctx.stroke(); } else { ctx.stroke(); ctx.fill(); }
    ctx.textAlign = left ? 'right' : 'left'; ctx.lineWidth = 3; ctx.strokeStyle = '#0b0e13'; ctx.strokeText(p.f.short, left ? x - 8 : x + 8, y);
    ctx.fillText(p.f.short, left ? x - 8 : x + 8, y);
  }
  // Radio loop outlines (Loops I-IV, Berkhuijsen et al. 1971): a circle of radius r around (l0, b0) in galactic coordinates.
  function loopOutline(ctx, g, d, lp) {
    const l0 = lp.l * Math.PI / 180, b0 = lp.b * Math.PI / 180, r = lp.radius * Math.PI / 180; let prev = null; ctx.beginPath();
    for (let t = 0; t <= 360; t += 3) {
      const th = t * Math.PI / 180, b = Math.asin(Math.sin(b0) * Math.cos(r) + Math.cos(b0) * Math.sin(r) * Math.cos(th)), l = l0
        + Math.atan2(Math.sin(th) * Math.sin(r) * Math.cos(b0), Math.cos(r) - Math.sin(b0) * Math.sin(b));
      const eq = A.galToEq(l * 180 / Math.PI, b * 180 / Math.PI), p = A.eqToHoriz(eq.ra, eq.dec, d.lat, d.lst);
      // Stryker disable next-line EqualityOperator: a computed elevation is never exactly 0
      if (p.el < 0) { prev = null; continue; }
      const x = g.X(p.az), y = g.Y(p.el);
      // Stryker disable next-line EqualityOperator: a computed jump is never exactly half the chart
      if (prev && Math.abs(x - prev.x) < g.pw / 2) ctx.lineTo(x, y); else ctx.moveTo(x, y); prev = { x, y };
    }
    ctx.stroke();
  }
  // Named hot sources and the coldest patches, placed where they are in the sky at the scrubbed time, and the radio loops.
  function features(ctx, g, d) {
    ctx.save(); ctx.font = '11px system-ui'; ctx.textBaseline = 'middle';
    // Stryker disable next-line ArrayDeclaration: a stray entry has no coordinates, so every comparison with it is false and no label is ever left out because of it
    const boxes = [];
    for (const p of d.features) featureMark(ctx, g, p, boxes);
    ctx.restore();
    ctx.save(); ctx.strokeStyle = 'rgba(255,179,71,.7)'; ctx.lineWidth = 1.5; ctx.setLineDash([2, 4]);
    for (const lp of d.loops) loopOutline(ctx, g, d, lp);
    ctx.restore();
  }
  /* d = { lat, lst (local sidereal time, degrees), freq, beam, samples, i0, i1 (sample range of the selected day), cur (the sample at the scrubbed time),
   *       horizon, margin, minEl, sunKeep, photo (function(ctx, rect) drawing the scan photo, or null),
 *       labels (draw feature names), features (PlanView.featurePositions(lat, lst)), loops (SkyFeatures.loops) } */
  function sky(ctx, g, d) {
    ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, g.w, g.h);
    heatMap(ctx, g, d); grid(ctx, g); galacticPlane(ctx, g, d);
    ctx.setLineDash([2, 3]); track(ctx, g, d, SUN, () => COL.sun, 2); ctx.setLineDash([]);
    obstructions(ctx, g, d);
    track(ctx, g, d, MOON, s => stateColor(s) || '#666', 4);
    markers(ctx, g, d);
    ctx.strokeStyle = '#2b3440'; ctx.lineWidth = 1; ctx.strokeRect(g.ml, g.mt, g.pw, g.ph);
    if (d.labels) features(ctx, g, d);
  }

  const api = { MAXEL, geometry, sky };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SkyDraw = api;
})(globalThis);   // globalThis is window in a browser
