/* Obstruction configuration page: paint, add blocks, import/export, panorama photo, saved profiles.
 * Edits the working horizon of the stored planner state (and mirrors it into the active site). */
(function () {
  'use strict';
  const M = window.Model, OV = window.ObstructView, OIO = window.ObstructIO, Tour = window.Tour, ENV = window.EME_ENV || { key: k => k };
  const KEY = ENV.key('eme-planner-v1');
  const $ = id => document.getElementById(id);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const cloneHz = h => M.cloneHorizon(h), MAXEL = 60;

  const read = () => {
    let S = {}; try { S = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { S = {}; }
    if (!S.horizon || !Array.isArray(S.horizon.el)) S.horizon = M.makeHorizon(5, 0);
    if (S.lat == null) S.lat = 52; if (S.lon == null) S.lon = -1; if (!S.brush) S.brush = 10;
    return S;
  };
  // Re-read, change, mirror into the active site, write back and sync.
  function mutate(fn) {
    const S = read(); if (fn(S) === false) return false;
    const site = S.activeSite && (S.sites || []).find(s => s.id === S.activeSite);
    if (site) { site.horizon = cloneHz(S.horizon); site.lat = S.lat; site.lon = S.lon; }
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { alert('Could not save: ' + e.message); return false; }
    if (window.Sync) window.Sync.noteChange();
    render(); return true;
  }

  /* ---------- profile chart ---------- */
  const g = { ml: 34, mr: 8, mt: 8, mb: 22, pw: 0, ph: 0 };
  const gx = az => g.ml + az / 360 * g.pw, gy = el => g.mt + g.ph * (1 - el / MAXEL),
    gAz = x => clamp((x - g.ml) / g.pw * 360, 0, 359.999), gEl = y => clamp((1 - (y - g.mt) / g.ph) * MAXEL, 0, MAXEL);
  let work = null;   // horizon being painted (local copy while dragging)
  let bdrop = null, bdropId = null, focusBin = null;   // panorama picture behind the chart; bin picked from the review list
  let paintType = 'keep', paintDepth = 0, paintLayer = 'top';   // paintDepth 0 = use the default depth

  function setup(cv, h) {
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 600;
    cv.style.height = h + 'px'; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return { ctx, w, h };
  }
  const chart = {
    grid(ctx, w, h) {
      ctx.font = '10px system-ui'; ctx.textAlign = 'right'; ctx.fillStyle = '#8aa'; ctx.strokeStyle = '#1d2736'; ctx.lineWidth = 1;
      for (let e = 0; e <= MAXEL; e += 10) { const y = gy(e); ctx.beginPath(); ctx.moveTo(g.ml, y); ctx.lineTo(w - g.mr, y); ctx.stroke(); ctx.fillText(e + '°', g.ml - 4, y + 3); }
      ctx.textAlign = 'center';
      for (let a = 0; a <= 360; a += 30) {
        const x = gx(a); ctx.beginPath(); ctx.moveTo(x, g.mt); ctx.lineTo(x, g.mt + g.ph); ctx.stroke();
        const lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'W', 360: 'N' }[a] || a + '°'; ctx.fillText(lab, x, h - 7);
      }
    },
    bars(ctx, hz, bw, faded) {
      ctx.save(); if (faded) ctx.globalAlpha = 0.42;
      hz.el.forEach((e, i) => { const y = gy(Math.min(e, MAXEL)); ctx.fillStyle = OV.TYCOL[(hz.ty && hz.ty[i]) || 0]; ctx.fillRect(g.ml + i * bw, y, Math.ceil(bw), g.mt + g.ph - y); });
      // the solid base under the obstruction, drawn over its upper part in the solid colour
      if (hz.sb) hz.sb.forEach((b, i) => { if (!(b > 0)) return; const y = gy(Math.min(b, MAXEL)); ctx.fillStyle = OV.TYCOL[0]; ctx.fillRect(g.ml + i * bw, y, Math.ceil(bw), g.mt + g.ph - y); });
      ctx.restore();
      // how sure each direction's type is: bright = you confirmed it, amber = unsure guess, pale = confident guess
      if (hz.tq) hz.el.forEach((e, i) => { const q = hz.tq[i]; if (q < 0 || !(e > 0)) return; ctx.fillStyle = OV.tickColor(q); ctx.fillRect(g.ml + i * bw, g.mt + g.ph - 5, Math.ceil(bw) - 1, 5); });
    },
    outline(ctx, hz, bw) {
      ctx.strokeStyle = '#ff9a3c'; ctx.lineWidth = 1.5; ctx.beginPath();
      hz.el.forEach((e, i) => { const y = gy(Math.min(e, MAXEL)); if (i === 0) ctx.moveTo(g.ml, y); else ctx.lineTo(g.ml + i * bw, y); ctx.lineTo(g.ml + (i + 1) * bw, y); });
      ctx.stroke();
      if (!hz.sb) return;
      ctx.strokeStyle = '#ffffffcc'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.2; ctx.beginPath();
      hz.sb.forEach((b, i) => { if (b > 0) { const y = gy(Math.min(b, MAXEL)); ctx.moveTo(g.ml + i * bw, y); ctx.lineTo(g.ml + (i + 1) * bw, y); } });
      ctx.stroke(); ctx.setLineDash([]);
    },
    draw() {
      const S = read(), hz = work || S.horizon, cv = $('hz');
      const { ctx, w, h } = setup(cv, clamp(Math.round(cv.clientWidth * 0.32), 220, 380));
      g.pw = w - g.ml - g.mr; g.ph = h - g.mt - g.mb;
      ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, w, h);
      const showPh = bdrop && $('showPhoto').checked;
      if (showPh) window.Backdrop.draw(ctx, bdrop, { x: g.ml, y: g.mt, w: g.pw, h: g.ph }, MAXEL, 1);
      chart.grid(ctx, w, h);
      const bw = g.pw / hz.el.length;
      chart.bars(ctx, hz, bw, showPh);
      if (focusBin !== null) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(g.ml + focusBin * bw, g.mt, Math.ceil(bw), g.ph); }
      chart.outline(ctx, hz, bw);
      const over = hz.el.filter(e => e > MAXEL).length;
      if (over) { ctx.fillStyle = '#ffb4b4'; ctx.textAlign = 'right'; ctx.fillText(over + ' bin(s) above ' + MAXEL + '°', w - g.mr - 4, g.mt + 12); }
    },
  };

  // The panorama picture behind the chart: load it when the profile points at a different one.
  function syncBackdrop(ph) {
    $('phRow').style.display = ph ? 'flex' : 'none';
    if (!ph) { bdrop = null; bdropId = null; return; }
    if (bdropId === ph.id) return;
    bdropId = ph.id; bdrop = null;
    window.Backdrop.get(ph).then(b => { if (bdropId !== ph.id) return; if (b) { bdrop = b; chart.draw(); } else bdropId = null; });
  }
  // The list of the suggester's guesses (bins you did not tag yourself), least sure first.
  function renderReview(hz) {
    const guess = OV.guesses(hz);
    $('review').hidden = !guess.length;
    if (!guess.length) return;
    $('revText').textContent = OV.reviewText(guess, hz.bin);
    $('revList').innerHTML = OV.reviewListHtml(guess, hz);
  }
  function renderLossForm(S) {
    const f = OV.lossForm(S, M.DEF_LOSS, M.DEPTHS);
    $('depthSel').innerHTML = f.options; $('depthSel').value = f.sel;
    $('lossDepth').value = f.tb.depth; $('lossBare').value = f.tb.decid_bare; $('lossLeaf').value = f.tb.decid_leaf; $('lossEver').value = f.tb.evergreen;
    $('lossNow').textContent = OV.lossNowText(S, M.lossDb);
  }
  function render() {
    const S = read(), site = S.activeSite && (S.sites || []).find(s => s.id === S.activeSite);
    $('who').innerHTML = OV.whoHtml(site, site ? M.latLonToLoc(site.lat, site.lon) : '');
    $('brush').value = S.brush; $('bin').value = S.horizon.bin; $('paintLayer').value = paintLayer;
    $('tyKeys').innerHTML = OV.keysHtml(paintType, paintLayer === 'base');
    $('tySummary').textContent = OV.typeSummary(S.horizon);
    syncBackdrop(S.horizon.photo);
    renderReview(S.horizon);
    renderLossForm(S);
    chart.draw();
  }

  // Where a pointer event is on the chart: { x, y } in chart pixels.
  const chartPos = (cv, e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  // Paint under the pointer (dragging from bin `from`, or only the bin under it when null); returns the bin under the pointer.
  function paintAt(cv, e, from) {
    const p = chartPos(cv, e), c = Math.floor(gAz(p.x) / work.bin), half = OV.brushHalf(read().brush, work.bin);
    return OV.paintRun(work, c, from, half, { el: Math.round(gEl(p.y)), type: paintType, depth: paintDepth, layer: paintLayer });
  }
  function bindChart() {
    const cv = $('hz'); let dragging = false, lastBin = null;
    cv.addEventListener('pointerdown', e => { work = cloneHz(read().horizon); dragging = true; cv.setPointerCapture(e.pointerId); lastBin = paintAt(cv, e, null); chart.draw(); });
    cv.addEventListener('pointermove', e => {
      const p = chartPos(cv, e);
      if (dragging) { lastBin = paintAt(cv, e, lastBin); chart.draw(); }
      if (p.x >= g.ml && p.x <= g.ml + g.pw && p.y >= g.mt && p.y <= g.mt + g.ph) {
        const hz = work || read().horizon; $('hzReadout').textContent = OV.readoutText(gAz(p.x), M.horizonAt(hz, gAz(p.x)), M.baseAt(hz, gAz(p.x)));
      }
    });
    const end = () => { if (!dragging) return; dragging = false; lastBin = null; const w = work; work = null; mutate(S => { S.horizon = w; }); };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(chart.draw, 100); });
  }

  const tools = {
    review() {
      $('showPhoto').addEventListener('change', chart.draw);
      $('revList').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (!b) return; focusBin = +b.dataset.i; chart.draw(); $('hz').scrollIntoView({ block: 'center', behavior: 'smooth' }); });
      $('revConfirm').addEventListener('click', () => { focusBin = null; mutate(S => { S.horizon.tq = S.horizon.tq.map(q => (q >= 0 && q <= 100 ? 101 : q)); }); });
    },
    paint() {
      $('brush').addEventListener('change', () => mutate(S => { S.brush = +$('brush').value; }));
      const depthOpts = OV.depthOptions(M.DEPTHS);
      $('paintDepth').innerHTML = depthOpts; $('blkDp').innerHTML = depthOpts;
      $('paintDepth').addEventListener('change', () => { paintDepth = +$('paintDepth').value; });
      $('paintLayer').addEventListener('change', () => { paintLayer = $('paintLayer').value; render(); });
      $('tyKeys').addEventListener('click', e => { const b = e.target.closest('button[data-type]'); if (!b || b.disabled) return; paintType = b.dataset.type; render(); });
      $('bin').addEventListener('change', () => mutate(S => { S.horizon = M.resampleHorizon(S.horizon, +$('bin').value); }));
      $('blkAdd').addEventListener('click', () => {
        const a = ((+$('blkFrom').value % 360) + 360) % 360, b = ((+$('blkTo').value % 360) + 360) % 360, e = clamp(+$('blkEl').value, 0, 90);
        const base = +$('blkBase').value > 0 ? clamp(+$('blkBase').value, 0, e) : null;
        const ty = $('blkTy').value === 'keep' ? null : +$('blkTy').value, dp = ty === 1 || ty === 2 ? +$('blkDp').value : null;
        mutate(S => { M.paintBlock(S.horizon, a, b, e, { force: false, ty, dp, base }); });
      });
    },
    loss() {
      const lossSet = () => mutate(S => { S.lossTable = OV.lossTableFrom({ depth: $('lossDepth').value, bare: $('lossBare').value, leaf: $('lossLeaf').value, ever: $('lossEver').value }); });
      $('depthSel').addEventListener('change', () => { if ($('depthSel').value !== 'custom') { $('lossDepth').value = $('depthSel').value; lossSet(); } else $('lossDepth').focus(); });
      ['lossDepth', 'lossBare', 'lossLeaf', 'lossEver'].forEach(id => $(id).addEventListener('change', lossSet));
      $('lossReset').addEventListener('click', () => mutate(S => { S.lossTable = {}; }));
    },
    clear() {
      $('hzFlat').addEventListener('click', () => { if (confirm('Clear all obstructions back to a flat 0° horizon?')) mutate(S => { S.horizon = M.makeHorizon(S.horizon.bin, 0); }); });
    },
  };
  function bindTools() { tools.review(); tools.paint(); tools.loss(); tools.clear(); }

  /* ---------- saved profiles (backend) ---------- */
  const profiles = {
    record(source, label) {
      if (!window.Sync || !window.Sync.ready()) return Promise.resolve(false);
      const S = read();
      return window.Sync.scans.create({ label, source, bin: S.horizon.bin, el: S.horizon.el, lat: S.lat, lon: S.lon }).then(r => r.ok).catch(() => false);
    },
    async refresh() {
      const hint = $('profHint'), tbl = $('profTable'), Sy = window.Sync;
      hint.textContent = OIO.profileHint(!!(Sy && Sy.available), !!(Sy && Sy.ready()));
      if (hint.textContent) { tbl.innerHTML = ''; return; }
      let r; try { r = await Sy.scans.list(); } catch (e) { hint.textContent = 'Could not reach the backend.'; return; }
      if (!r.ok) { hint.textContent = 'Backend refused the request (' + r.status + ').'; return; }
      tbl.innerHTML = OIO.profileTable(r.json, d => new Date(d).toLocaleString());
    },
    async load(id) {
      const r = await window.Sync.scans.get(id);
      if (r.ok && confirm('Replace your current obstructions with "' + r.json.label + '"?')) { if (mutate(S => { S.horizon = cloneHz(r.json); })) $('profDlg').close(); }
    },
    bind() {
      const dlg = $('profDlg'), hint = $('profHint');
      $('profBtn').addEventListener('click', () => { dlg.showModal(); profiles.refresh(); });
      $('profClose').addEventListener('click', () => dlg.close());
      $('profSave').addEventListener('click', async () => {
        const name = $('profName').value.trim() || ('Profile ' + new Date().toLocaleDateString());
        if (!window.Sync || !window.Sync.ready()) { hint.textContent = 'Sign in to the backend first (☁ button).'; return; }
        const ok = await profiles.record('manual', name); hint.textContent = ok ? 'Saved ✓' : 'Could not save.'; if (ok) { $('profName').value = ''; profiles.refresh(); }
      });
      $('profTable').addEventListener('click', async e => {
        const ld = e.target.closest('[data-load]'), dl = e.target.closest('[data-del]');
        if (ld) await profiles.load(ld.dataset.load);
        else if (dl && confirm('Delete this saved profile? (The server keeps it in its trash folder.)')) { await window.Sync.scans.del(dl.dataset.del); profiles.refresh(); }
      });
    },
  };

  /* ---------- guided tour (steps and decisions: js/tour.js; popovers: vendored Driver.js) ---------- */
  const tour = {
    KEY: ENV.key('eme-tour-obstructions'),
    saved() { try { return JSON.parse(localStorage.getItem(tour.KEY) || 'null'); } catch (e) { return null; } },
    remember(outcome) { try { localStorage.setItem(tour.KEY, JSON.stringify(Tour.nextState(outcome))); } catch (e) { /* ignore */ } },
    // Extra buttons in the popover footer: skip the whole tour (welcome), or go straight to the phone scan (scan steps).
    addSkip(pop, d) {
      const b = document.createElement('button'); b.type = 'button'; b.id = 'tourSkip'; b.textContent = Tour.LABELS.skip; b.className = 'driver-popover-footer-btn';
      b.addEventListener('click', () => { tour.remember('skipped'); d.destroy(); }); pop.footerButtons.prepend(b);
    },
    addScan(pop) {
      const a = document.createElement('a'); a.href = 'scan.html'; a.className = 'driver-popover-footer-btn tourscan'; a.textContent = '📱 Open the phone scan'; pop.footerButtons.prepend(a);
    },
    start() {
      const list = Tour.popoverList(Tour.OBSTRUCTIONS_WELCOME, Tour.OBSTRUCTIONS_STEPS, sel => document.querySelector(sel), { welcome: p => tour.addSkip(p, d), scan: tour.addScan });
      const d = window.driver.js.driver(Object.assign(Tour.driverOptions(list), { onDestroyStarted: () => { tour.remember(Tour.outcomeOnClose(d.isLastStep())); d.destroy(); } }));
      d.drive();
    },
    init(hasObstructions) {
      $('tourBtn').addEventListener('click', () => tour.start());
      if (Tour.shouldAutoStartObstructions({ saved: tour.saved(), hasObstructions })) tour.start();
    },
  };

  async function init() {
    bindChart(); bindTools(); profiles.bind(); render(); tour.init(read().horizon.el.some(e => e > 0));
    window.addEventListener('storage', e => { if (e.key === KEY) render(); });
    if (window.Sync) { window.Sync.mountButton($('menuBtn')); await window.Sync.start(); bdropId = null; render(); }
  }
  init();
})();
