/* Draws the planner's day-detail chart (Moon elevation over 24 hours) and the multi-day timeline onto a 2D canvas context that the caller
 * hands in. No page globals: js/app.js sizes the canvas, gathers the data and calls detail() / timeline(). */
(function (root) {
  'use strict';
  // Stryker disable next-line all: the global name is only looked up in the browser; in Node the require path decides
  const need = (name, file) => ((typeof module !== 'undefined' && module.exports) ? require('./' + file + '.js') : root[name]);
  // Stryker disable next-line StringLiteral: as above
  const PV = need('PlanView', 'planview');
  const { COL, GRADE_COL, stateColor, pad } = PV;
  const MAXEL = 75;
  const BG = '#0b0e13', DIM = '#8b97a6';
  // The timeline's frame, shared with the page's click handler.
  const TL = { ml: 92, mr: 10, mt: 18, rowH: 34 };

  // A line along samples i0..i0+cnt, starting a new stroke after every gap (value < 0).
  function brokenLine(ctx, d, key, X, Y) {
    const i0 = d.i0, cnt = d.cnt; ctx.beginPath(); let started = false;
    for (let i = i0; i < i0 + cnt; i++) {
      const e = d.samples[i][key];
      if (e < 0) { started = false; continue; }
      if (!started) { ctx.moveTo(X((i - i0) / cnt), Y(e)); started = true; } else ctx.lineTo(X((i - i0) / cnt), Y(e));
    }
    ctx.stroke();
  }
  function detailGrid(ctx, f) {
    ctx.fillStyle = BG; ctx.fillRect(0, 0, f.w, f.h);
    ctx.strokeStyle = '#ffffff1a'; ctx.fillStyle = DIM; ctx.font = '11px system-ui'; ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    for (let el = 0; el <= MAXEL; el += 15) { ctx.beginPath(); ctx.moveTo(f.ml, f.Y(el)); ctx.lineTo(f.ml + f.pw, f.Y(el)); ctx.stroke(); ctx.fillText(el + '°', f.ml - 5, f.Y(el) + 4); }
    for (let hr = 0; hr <= 24; hr += 3) {
      ctx.textAlign = hr === 24 ? 'right' : 'center'; ctx.beginPath(); ctx.moveTo(f.X(hr / 24), f.mt);
      ctx.lineTo(f.X(hr / 24), f.mt + f.ph); ctx.stroke(); ctx.fillText(pad(hr) + ':00', f.X(hr / 24), f.h - 7);
    }
  }
  // The obstruction ceiling at the Moon's azimuth: a filled area with an orange edge.
  function ceiling(ctx, f, d) {
    const fx = i => f.X((i - d.i0) / d.cnt), top = i => f.Y(Math.max(0, d.samples[i].ceiling));
    ctx.beginPath(); ctx.moveTo(f.X(0), f.Y(0));
    for (let i = d.i0; i < d.i0 + d.cnt; i++) ctx.lineTo(fx(i), top(i));
    ctx.lineTo(f.X(1), f.Y(0)); ctx.closePath(); ctx.fillStyle = '#5b4a4566'; ctx.fill();
    ctx.strokeStyle = '#ff9a3c'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = d.i0; i < d.i0 + d.cnt; i++) { if (i === d.i0) ctx.moveTo(fx(i), top(i)); else ctx.lineTo(fx(i), top(i)); }
    ctx.stroke();
  }
  function moonLine(ctx, f, d) {
    const fx = i => f.X((i - d.i0) / d.cnt);
    for (let i = d.i0; i < d.i0 + d.cnt - 1; i++) {
      const a = d.samples[i], b = d.samples[i + 1]; if (a.el < 0 && b.el < 0) continue;
      ctx.strokeStyle = stateColor(a) || '#777'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(fx(i), f.Y(Math.max(0, a.el))); ctx.lineTo(fx(i + 1), f.Y(Math.max(0, b.el))); ctx.stroke();
    }
  }
  /* d = { samples, i0, cnt (samples in a day), scrubFrac (0..1 through the day), dxName (or null) } */
  function detail(ctx, w, h, d) {
    const f = { w, h, ml: 38, mr: 10, mt: 8, mb: 22 };
    f.pw = w - f.ml - f.mr; f.ph = h - f.mt - f.mb;
    f.X = fr => f.ml + fr * f.pw; f.Y = el => f.mt + f.ph * (1 - el / MAXEL);
    detailGrid(ctx, f); ceiling(ctx, f, d);
    ctx.strokeStyle = COL.sun + 'aa'; ctx.setLineDash([2, 3]); ctx.lineWidth = 1.5; brokenLine(ctx, d, 'sunEl', f.X, f.Y); ctx.setLineDash([]);
    if (d.dxName) { ctx.strokeStyle = COL.dx; ctx.lineWidth = 1.5; brokenLine(ctx, d, 'dxEl', f.X, f.Y); }
    moonLine(ctx, f, d);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.X(d.scrubFrac), f.mt); ctx.lineTo(f.X(d.scrubFrac), f.mt + f.ph); ctx.stroke();
    ctx.strokeStyle = '#2b3440'; ctx.strokeRect(f.ml, f.mt, f.pw, f.ph);
    ctx.textAlign = 'left'; ctx.fillStyle = DIM;
    ctx.fillText('Moon (coloured by state)  ·  orange = your obstruction + margin at the Moon\'s azimuth  ·  dotted = Sun'
      + (d.dxName ? '  ·  blue = Moon at ' + d.dxName : ''), f.ml + 6, f.mt + 12);
  }

  // Diagonal hatching over a background, for time the Moon is up but blocked by obstructions.
  function hatch(ctx, x, y, w, h, colors) {
    ctx.fillStyle = colors[0]; ctx.fillRect(x, y, w, h);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.strokeStyle = colors[1]; ctx.lineWidth = 1; ctx.beginPath();
    for (let k = -h; k < w; k += 6) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); }
    ctx.stroke(); ctx.restore();
  }
  // One sample's cell in a day row: the Moon's state (blocked, Sun in beam, usable by grade, foliage stripe) and the DX bar.
  function cell(ctx, i, x, y, bw, d) {
    const s = d.samples[i];
    if (s.state === 1) hatch(ctx, x, y + 4, bw, 14, ['#2a2220', '#5b4a45']);
    else if (s.state === 2) { ctx.fillStyle = COL.sunblk; ctx.fillRect(x, y + 4, bw, 14); }
    else if (s.state === 3) { ctx.fillStyle = GRADE_COL[s.grade]; ctx.fillRect(x, y + 4, bw, 14); if (s.loss > 0) { ctx.fillStyle = '#1f6b3a'; ctx.fillRect(x, y + 4, bw, 4); } }
    if (d.hasDx) dxBar(ctx, i, { x, y, bw }, d);
  }
  // The DX bar under a cell: mutual (coloured by loss when d.mutualCol is given, else white), DX can see the Moon, or not.
  function dxBar(ctx, i, at, d) {
    const s = d.samples[i];
    ctx.fillStyle = s.mutual ? (d.mutualCol && d.mutualCol[i]) || '#fff' : (s.dxEl >= d.dxMinEl ? COL.dx : '#1a212b');
    ctx.fillRect(at.x, at.y + 20, at.bw, s.mutual ? 8 : 5);
  }
  function dayRow(ctx, f, d, day) {
    const y = TL.mt + day * TL.rowH, sel = day === d.selDay;
    if (sel) { ctx.fillStyle = '#1d2a3a'; ctx.fillRect(0, y, f.w, TL.rowH); }
    ctx.fillStyle = sel ? '#fff' : '#aab6c5'; ctx.textAlign = 'left'; ctx.font = '12px system-ui';
    ctx.fillText(d.dayLabel(day), 8, y + 20);
    const bw = f.pw / d.cnt + 0.6;
    for (let k = 0; k < d.cnt; k++) cell(ctx, day * d.cnt + k, f.X(k / d.cnt), y, bw, d);
    ctx.strokeStyle = '#ffffff12'; ctx.beginPath(); ctx.moveTo(0, y + TL.rowH); ctx.lineTo(f.w, y + TL.rowH); ctx.stroke();
  }
  // Marks for the scrubbed time (white bar in its row) and for now (blue triangle on its day).
  function timeMarks(ctx, f, d) {
    const fr = d.scrubFrac, y = TL.mt + d.selDay * TL.rowH;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(f.X(fr), y); ctx.lineTo(f.X(fr), y + TL.rowH); ctx.stroke();
    ctx.lineWidth = 1;
    const nowF = d.nowFrac, nd = Math.floor(nowF);
    if (nd < 0 || nd >= d.days) return;
    ctx.fillStyle = '#4aa8ff'; ctx.beginPath(); const nx = f.X(nowF - nd), ny = TL.mt + nd * TL.rowH;
    ctx.moveTo(nx - 4, ny); ctx.lineTo(nx + 4, ny); ctx.lineTo(nx, ny + 6); ctx.fill();
  }
  // The canvas height the timeline needs for a number of days.
  const timelineHeight = days => TL.mt + days * TL.rowH + 4;
  /* d = { samples, days, cnt, selDay, scrubFrac (through the selected day), nowFrac (days since the start), hasDx, dxMinEl, dayLabel(day),
   *   mutualCol (optional: a colour per sample for the mutual bar) } */
  function timeline(ctx, w, h, d) {
    const f = { w, h, pw: w - TL.ml - TL.mr }; f.X = fr => TL.ml + fr * f.pw;
    ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
    ctx.font = '11px system-ui'; ctx.fillStyle = DIM; ctx.textAlign = 'center';
    for (let hr = 0; hr <= 24; hr += 3) ctx.fillText(pad(hr % 24), f.X(hr / 24), 12);
    for (let day = 0; day < d.days; day++) dayRow(ctx, f, d, day);
    ctx.strokeStyle = '#ffffff14';
    for (let hr = 0; hr <= 24; hr += 3) { ctx.beginPath(); ctx.moveTo(f.X(hr / 24), TL.mt); ctx.lineTo(f.X(hr / 24), h); ctx.stroke(); }
    timeMarks(ctx, f, d);
  }
  // Which day row and time of day (minutes) a click at x, y (in a canvas width of width) falls on, or null outside the rows.
  function timelinePick(x, y, width, days) {
    const day = Math.floor((y - TL.mt) / TL.rowH); if (day < 0 || day >= days) return null;
    const f = Math.max(0, Math.min(0.9999, (x - TL.ml) / (width - TL.ml - TL.mr)));
    return { day, minutes: Math.floor(f * 1440) };
  }

  const api = { TL, detail, timeline, timelineHeight, timelinePick };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DayDraw = api;
})(globalThis);   // globalThis is window in a browser
