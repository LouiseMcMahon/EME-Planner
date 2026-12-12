/* Obstruction configuration page: paint, add blocks, import/export, panorama photo, saved profiles.
 * Edits the working horizon of the stored planner state (and mirrors it into the active site). */
(function () {
  'use strict';
  const M = window.Model, P = window.Photo, ENV = window.EME_ENV || { key: k => k };
  const KEY = ENV.key('eme-planner-v1');
  const $ = id => document.getElementById(id);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cloneHz = h => M.cloneHorizon(h);
  const MAXEL = 60;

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
  const gx = az => g.ml + az / 360 * g.pw, gy = el => g.mt + g.ph * (1 - el / MAXEL);
  const gAz = x => clamp((x - g.ml) / g.pw * 360, 0, 359.999), gEl = y => clamp((1 - (y - g.mt) / g.ph) * MAXEL, 0, MAXEL);
  let work = null;   // horizon being painted (local copy while dragging)
  let bdrop = null, bdropId = null, focusBin = null;   // panorama picture behind the chart; bin picked from the review list
  let paintType = 'keep', paintDepth = 0;   // paintDepth 0 = use the default depth
  const TYCOL = ['#7a5b4f', '#6fae4a', '#1f7a4a'], TYNAME = ['Building / solid', 'Deciduous foliage', 'Evergreen foliage'];

  function setup(cv, h) {
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 600;
    cv.style.height = h + 'px'; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return { ctx, w, h };
  }
  function drawChart() {
    const S = read(), hz = work || S.horizon, cv = $('hz');
    const { ctx, w, h } = setup(cv, clamp(Math.round(cv.clientWidth * 0.32), 220, 380));
    g.pw = w - g.ml - g.mr; g.ph = h - g.mt - g.mb;
    ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, w, h);
    const showPh = bdrop && $('showPhoto').checked;
    if (showPh) window.Backdrop.draw(ctx, bdrop, { x: g.ml, y: g.mt, w: g.pw, h: g.ph }, MAXEL, 1);
    ctx.font = '10px system-ui'; ctx.textAlign = 'right'; ctx.fillStyle = '#8aa'; ctx.strokeStyle = '#1d2736'; ctx.lineWidth = 1;
    for (let e = 0; e <= MAXEL; e += 10) { const y = gy(e); ctx.beginPath(); ctx.moveTo(g.ml, y); ctx.lineTo(w - g.mr, y); ctx.stroke(); ctx.fillText(e + '°', g.ml - 4, y + 3); }
    ctx.textAlign = 'center';
    for (let a = 0; a <= 360; a += 30) {
      const x = gx(a); ctx.beginPath(); ctx.moveTo(x, g.mt); ctx.lineTo(x, g.mt + g.ph); ctx.stroke();
      const lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'W', 360: 'N' }[a] || a + '°'; ctx.fillText(lab, x, h - 7);
    }
    const n = hz.el.length, bw = g.pw / n;
    ctx.strokeStyle = '#ff9a3c'; ctx.lineWidth = 1.5;
    ctx.save(); if (showPh) ctx.globalAlpha = 0.42;
    hz.el.forEach((e, i) => { const y = gy(Math.min(e, MAXEL)); ctx.fillStyle = TYCOL[(hz.ty && hz.ty[i]) || 0]; ctx.fillRect(g.ml + i * bw, y, Math.ceil(bw), g.mt + g.ph - y); });
    ctx.restore();
    // how sure each direction's type is: bright = you confirmed it, amber = unsure guess, pale = confident guess
    if (hz.tq) hz.el.forEach((e, i) => { const q = hz.tq[i]; if (q < 0 || !(e > 0)) return; ctx.fillStyle = q > 100 ? '#58d68d' : q < 60 ? '#ffb020' : '#cbd5e1'; ctx.fillRect(g.ml + i * bw, g.mt + g.ph - 5, Math.ceil(bw) - 1, 5); });
    if (focusBin !== null) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(g.ml + focusBin * bw, g.mt, Math.ceil(bw), g.ph); }
    ctx.beginPath();
    hz.el.forEach((e, i) => { const y = gy(Math.min(e, MAXEL)); if (i === 0) ctx.moveTo(g.ml, y); else ctx.lineTo(g.ml + i * bw, y); ctx.lineTo(g.ml + (i + 1) * bw, y); });
    ctx.stroke();
    const over = hz.el.filter(e => e > MAXEL).length;
    if (over) { ctx.fillStyle = '#ffb4b4'; ctx.textAlign = 'right'; ctx.fillText(over + ' bin(s) above ' + MAXEL + '°', w - g.mr - 4, g.mt + 12); }
  }

  function render() {
    const S = read(), site = S.activeSite && (S.sites || []).find(s => s.id === S.activeSite);
    $('who').innerHTML = site ? 'Editing the obstructions of site <b>' + esc(site.name) + '</b> (' + esc(M.latLonToLoc(site.lat, site.lon)) + '). <a href="sites.html">Switch or manage sites</a>'
      : 'Editing your <b>working profile</b> (not saved as a site). <a href="sites.html">Manage sites</a>';
    $('brush').value = S.brush; $('bin').value = S.horizon.bin; $('paintType').value = paintType;
    $('tyLegend').innerHTML = TYNAME.map((n, i) => '<span><i style="background:' + TYCOL[i] + '"></i>' + n + '</span>').join('');
    const ownDepth = S.horizon.dp ? S.horizon.dp.filter((d, i) => d > 0 && S.horizon.el[i] > 0).length : 0;
    const cnt = [0, 0, 0]; S.horizon.el.forEach((e, i) => { if (e > 0) cnt[(S.horizon.ty && S.horizon.ty[i]) || 0]++; });
    const deg = c => Math.round(c * S.horizon.bin) + '°';
    $('tySummary').textContent = 'Obstructed directions: ' + deg(cnt[0]) + ' solid, ' + deg(cnt[1]) + ' deciduous foliage, ' + deg(cnt[2]) + ' evergreen foliage. Anything not tagged counts as solid.' + (ownDepth ? ' ' + Math.round(ownDepth * S.horizon.bin) + '° have their own foliage depth; the rest use the default.' : '');
    // panorama picture behind the chart
    const ph = S.horizon.photo; $('phRow').style.display = ph ? 'flex' : 'none';
    if (!ph) { bdrop = null; bdropId = null; }
    else if (bdropId !== ph.id) {
      bdropId = ph.id; bdrop = null;
      window.Backdrop.get(ph).then(b => { if (bdropId !== ph.id) return; if (b) { bdrop = b; drawChart(); } else bdropId = null; });
    }
    // review of the suggester's guesses (bins you did not tag yourself)
    const tq = S.horizon.tq, hzb = S.horizon.bin, guess = [];
    if (tq) S.horizon.el.forEach((e, i) => { if (e > 0 && tq[i] >= 0 && tq[i] <= 100) guess.push({ i, q: tq[i] }); });
    $('review').hidden = !guess.length;
    if (guess.length) {
      const low = guess.filter(x => x.q < 60).length, sorted = guess.slice().sort((a, b) => a.q - b.q).slice(0, 8);
      $('revText').textContent = guess.length + ' of the obstructed directions (' + Math.round(guess.length * hzb) + '°) were typed by the suggester, not by you; ' + low + ' of them it was unsure about, and unsure ones are saved as solid. Pale ticks along the chart bottom are confident guesses, amber are unsure, green are yours. Least sure first:';
      $('revList').innerHTML = sorted.map(x => '<button class="chip" data-i="' + x.i + '">' + Math.round(x.i * hzb) + '–' + Math.round((x.i + 1) * hzb) + '° · ' + TYNAME[(S.horizon.ty && S.horizon.ty[x.i]) || 0].split(' ')[0] + ' · ' + x.q + '%</button>').join('');
    }
    const tb = Object.assign({}, M.DEF_LOSS, S.lossTable || {});
    const dp = M.DEPTHS.find(d => d.m === +tb.depth); $('depthSel').innerHTML = M.DEPTHS.map(d => '<option value="' + d.m + '">' + d.label + '</option>').join('') + '<option value="custom">Custom depth…</option>'; $('depthSel').value = dp ? dp.m : 'custom'; $('lossDepth').value = tb.depth; $('lossBare').value = tb.decid_bare; $('lossLeaf').value = tb.decid_leaf; $('lossEver').value = tb.evergreen;
    const f = S.freq || 144; $('lossNow').textContent = 'At ' + f + ' MHz: bare ' + M.lossDb(1, f, 'bare', S.lossTable).toFixed(1) + ' dB, in leaf ' + M.lossDb(1, f, 'leaf', S.lossTable).toFixed(1) + ' dB, evergreen ' + M.lossDb(2, f, 'leaf', S.lossTable).toFixed(1) + ' dB. Current budget: ' + (S.maxLoss == null ? 3 : S.maxLoss) + ' dB (set on the planner).';
    drawChart();
  }

  function bindChart() {
    const cv = $('hz'); let dragging = false, lastBin = null;
    const paintAt = (e, from) => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const el = Math.round(gEl(y)), az = gAz(x), n = work.el.length, b = work.bin, c = Math.floor(az / b), half = Math.max(0, Math.round(read().brush / b / 2 - 0.0001));
      const f = from === null ? c : from, step = c >= f ? 1 : -1;
      if (paintType !== 'keep' && !work.ty) work.ty = new Array(n).fill(0);
      for (let k = f; k !== c + step; k += step) for (let o = -half; o <= half; o++) { const j = ((k + o) % n + n) % n; work.el[j] = el < 1 ? 0 : el; if (paintType !== 'keep') work.ty[j] = el < 1 ? 0 : +paintType;
        if (el < 1) { if (work.dp) work.dp[j] = 0; } else if (paintType === '1' || paintType === '2') { if (!work.dp) work.dp = new Array(n).fill(0); work.dp[j] = paintDepth; } }
      return c;
    };
    cv.addEventListener('pointerdown', e => { work = cloneHz(read().horizon); dragging = true; cv.setPointerCapture(e.pointerId); lastBin = paintAt(e, null); drawChart(); });
    cv.addEventListener('pointermove', e => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (dragging) { lastBin = paintAt(e, lastBin); drawChart(); }
      if (x >= g.ml && x <= g.ml + g.pw && y >= g.mt && y <= g.mt + g.ph) {
        const hz = work || read().horizon; $('hzReadout').textContent = 'az ' + gAz(x).toFixed(0) + '°  ·  obstruction there ' + M.horizonAt(hz, gAz(x)) + '°';
      }
    });
    const end = () => { if (!dragging) return; dragging = false; lastBin = null; const w = work; work = null; mutate(S => { S.horizon = w; }); };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(drawChart, 100); });
  }

  function bindTools() {
    $('showPhoto').addEventListener('change', drawChart);
    $('revList').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (!b) return; focusBin = +b.dataset.i; drawChart(); $('hz').scrollIntoView({ block: 'center', behavior: 'smooth' }); });
    $('revConfirm').addEventListener('click', () => { focusBin = null; mutate(S => { S.horizon.tq = S.horizon.tq.map(q => (q >= 0 && q <= 100 ? 101 : q)); }); });
    $('brush').addEventListener('change', () => mutate(S => { S.brush = +$('brush').value; }));
    const depthOpts = '<option value="0">Default depth (setting below)</option>' + M.DEPTHS.map(d => '<option value="' + d.m + '">' + d.label + '</option>').join('');
    $('paintDepth').innerHTML = depthOpts; $('blkDp').innerHTML = depthOpts;
    $('paintDepth').addEventListener('change', () => { paintDepth = +$('paintDepth').value; });
    $('paintType').addEventListener('change', () => { paintType = $('paintType').value; });
    const lossSet = () => mutate(S => { S.lossTable = { depth: Math.max(0, +$('lossDepth').value || 0), decid_bare: Math.max(0, +$('lossBare').value || 0), decid_leaf: Math.max(0, +$('lossLeaf').value || 0), evergreen: Math.max(0, +$('lossEver').value || 0) }; });
    $('depthSel').addEventListener('change', () => { if ($('depthSel').value !== 'custom') { $('lossDepth').value = $('depthSel').value; lossSet(); } else $('lossDepth').focus(); });
    ['lossDepth', 'lossBare', 'lossLeaf', 'lossEver'].forEach(id => $(id).addEventListener('change', lossSet));
    $('lossReset').addEventListener('click', () => mutate(S => { S.lossTable = {}; }));
    $('bin').addEventListener('change', () => mutate(S => { S.horizon = M.resampleHorizon(S.horizon, +$('bin').value); }));
    $('blkAdd').addEventListener('click', () => {
      const a = ((+$('blkFrom').value % 360) + 360) % 360, b = ((+$('blkTo').value % 360) + 360) % 360, e = clamp(+$('blkEl').value, 0, 90);
      const ty = $('blkTy').value === 'keep' ? null : +$('blkTy').value, dp = ty === 1 || ty === 2 ? +$('blkDp').value : null;
      mutate(S => { M.paintBlock(S.horizon, a, b, e, { force: false, ty, dp }); });
    });
    $('hzFlat').addEventListener('click', () => { if (confirm('Clear all obstructions back to a flat 0° horizon?')) mutate(S => { S.horizon = M.makeHorizon(S.horizon.bin, 0); }); });
    $('hzExport').addEventListener('click', () => {
      const S = read(), blob = new Blob([JSON.stringify({ lat: S.lat, lon: S.lon, bin: S.horizon.bin, el: S.horizon.el, ty: S.horizon.ty }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'eme-horizon.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    $('hzImport').addEventListener('click', () => $('hzFile').click());
    $('hzFile').addEventListener('change', async () => {
      const f = $('hzFile').files[0]; if (!f) return; const txt = await f.text(); $('hzFile').value = '';
      try {
        let hz;
        if (/^\s*[{[]/.test(txt)) { const j = JSON.parse(txt); if (!Array.isArray(j.el)) throw 0; hz = { bin: j.bin || 360 / j.el.length, el: j.el.map(Number) }; if (Array.isArray(j.ty) && j.ty.length === hz.el.length && j.ty.every(v => v === 0 || v === 1 || v === 2)) hz.ty = j.ty.slice(); }
        else {
          const pts = txt.split(/\r?\n/).map(l => l.split(/[,\s;]+/).map(Number)).filter(r => r.length >= 2 && !isNaN(r[0]) && !isNaN(r[1])).map(r => ({ az: r[0], el: r[1] }));
          if (!pts.length) throw 0; hz = M.horizonFromPoints(pts, read().horizon.bin);
        }
        if (!(hz.bin >= 1 && 360 % hz.bin === 0 && hz.el.length === 360 / hz.bin && hz.el.every(v => isFinite(v) && v >= 0 && v <= 90))) throw 0;
        mutate(S => { S.horizon = hz; });
      } catch (e) { alert('Could not read that file. Use Export JSON, or CSV lines of azimuth,elevation.'); }
    });
  }

  /* ---------- panorama photo import ---------- */
  function bindPhoto() {
    const dlg = $('photoDlg'), cv = $('phCv');
    let src = null, marker = null, ys = null, bins = null, pending = false;
    const vals = () => ({ span: clamp(+$('phSpan').value || 360, 10, 360), left: ((+$('phLeft').value || 0) % 360 + 360) % 360, hz: +$('phHz').value / 100, sens: +$('phSens').value });
    function compute() {
      if (!src) return; const v = vals();
      ys = P.median3(P.skylineRows(src.data, src.W, src.H, v.sens));
      bins = P.toBins(P.columnElevations(ys, src.W, v.span, v.hz * src.H), v.span, v.left, read().horizon.bin);
    }
    function draw() {
      pending = false; if (!src) return; compute();
      const v = vals(), w = cv.clientWidth || 800, h = Math.round(w * src.H / src.W), sc = w / src.W, { ctx } = setup(cv, h);
      ctx.drawImage(src.cv, 0, 0, w, h);
      ctx.strokeStyle = '#ff9a3c'; ctx.lineWidth = 2; ctx.beginPath();
      for (let x = 0; x < src.W; x++) { const px = (x + 0.5) * sc, py = ys[x] * sc; if (x === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
      ctx.stroke();
      ctx.strokeStyle = '#33d6ff'; ctx.setLineDash([8, 5]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, v.hz * h); ctx.lineTo(w, v.hz * h); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = '11px system-ui'; ctx.textAlign = 'center'; ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 1;
      for (let a = 0; a < 360; a += 15) {
        const d = ((a - v.left) % 360 + 360) % 360; if (d > v.span) continue;
        const x = d / v.span * w; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 14); ctx.stroke();
        ctx.fillStyle = '#000a'; ctx.fillRect(x - 14, 14, 28, 14); ctx.fillStyle = '#fff'; ctx.fillText(a + '°', x, 25);
      }
      if (marker !== null) { ctx.strokeStyle = '#ff7ad9'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(marker * sc, 0); ctx.lineTo(marker * sc, h); ctx.stroke(); }
      $('phHzV').textContent = (v.hz * 100).toFixed(1) + '%'; $('phSensV').textContent = v.sens;
      const hi = Math.max(...bins.el), covN = bins.covered.filter(Boolean).length, bin = read().horizon.bin;
      $('phReadout').textContent = 'Covers ' + Math.round(covN * bin) + '° of azimuth · highest obstruction found ' + hi.toFixed(1) + '° · ' + bins.el.filter(e => e > 0).length + ' of ' + covN + ' bins obstructed';
    }
    const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(draw); } };
    $('photoBtn').addEventListener('click', () => { dlg.showModal(); schedule(); });
    $('phClose').addEventListener('click', () => dlg.close()); $('phCancel').addEventListener('click', () => dlg.close());
    ['phSpan', 'phLeft', 'phHz', 'phSens'].forEach(id => $(id).addEventListener('input', schedule));
    window.addEventListener('resize', () => { if (dlg.open) schedule(); });

    async function showExif(file) {
      const box = $('phExif'); box.hidden = true; box.innerHTML = '';
      let ex = null; try { ex = window.Exif.readExif(await file.arrayBuffer()); } catch (e) { /* ignore */ }
      const isHeic = /heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name); let html = '';
      if (isHeic) html += 'HEIC photos cannot be read by most browsers. Export or AirDrop as JPEG (iPhone: Settings › Camera › Formats › Most Compatible, or choose "Most Compatible" when sharing). ';
      if (ex && (ex.lat !== null || ex.heading !== null)) {
        html += '<b>Photo metadata found:</b> ';
        if (ex.lat !== null) html += 'location ' + M.latLonToLoc(ex.lat, ex.lon) + ' (' + ex.lat.toFixed(4) + ', ' + ex.lon.toFixed(4) + ') <button id="phUseLoc">Use as my location</button> ';
        if (ex.heading !== null) html += 'compass heading ' + ex.heading.toFixed(0) + '° ' + (ex.headingRef === 'M' ? '(magnetic, not true north)' : '(true)') + ' <button id="phUseHead">Use as azimuth at left edge</button> <span class="dim">(for a panorama it is unclear which point the heading refers to, so check against a landmark)</span>';
      } else if (!isHeic) html += 'No location or compass data in this photo, so set the azimuth by hand or with a landmark.';
      if (!html) return; box.innerHTML = html; box.hidden = false;
      const ul = $('phUseLoc'), uh = $('phUseHead');
      if (ul) ul.onclick = () => { mutate(S => { S.lat = ex.lat; S.lon = ex.lon; }); ul.textContent = 'Location set ✓'; };
      if (uh) uh.onclick = () => { $('phLeft').value = ex.heading.toFixed(1); schedule(); uh.textContent = 'Heading set ✓'; };
    }
    $('phFile').addEventListener('change', () => {
      const f = $('phFile').files[0]; if (!f) return; showExif(f);
      const url = URL.createObjectURL(f), img = new Image();
      img.onload = () => {
        const sc = Math.min(1, 2400 / img.width), W = Math.round(img.width * sc), H = Math.round(img.height * sc);
        const oc = document.createElement('canvas'); oc.width = W; oc.height = H;
        const octx = oc.getContext('2d', { willReadFrequently: true }); octx.drawImage(img, 0, 0, W, H);
        src = { cv: oc, data: octx.getImageData(0, 0, W, H).data, W, H }; marker = null; URL.revokeObjectURL(url);
        $('phSpan').value = 360; $('phHz').value = Math.abs(W / H - 2) < 0.1 ? 50 : 65; schedule();
      };
      img.onerror = () => alert('Could not read that image.'); img.src = url;
    });
    cv.addEventListener('click', e => { if (!src) return; const r = cv.getBoundingClientRect(); marker = (e.clientX - r.left) / r.width * src.W; $('phBear').value = ''; $('phBear').focus(); schedule(); });
    $('phBear').addEventListener('change', () => {
      if (marker === null) return; const b = parseFloat($('phBear').value); if (isNaN(b)) return;
      const v = vals(); $('phLeft').value = (((b - marker / src.W * v.span) % 360 + 360) % 360).toFixed(1); schedule();
    });
    $('phApply').addEventListener('click', () => {
      if (!src) { alert('Choose a photo first.'); return; } compute();
      if (mutate(S => { bins.el.forEach((e, i) => { if (bins.covered[i]) S.horizon.el[i] = e; }); })) { dlg.close(); recordProfile('photo', 'Photo import ' + new Date().toLocaleDateString()); }
    });
  }

  /* ---------- saved profiles (backend) ---------- */
  function recordProfile(source, label) {
    if (!window.Sync || !window.Sync.ready()) return Promise.resolve(false);
    const S = read();
    return window.Sync.scans.create({ label, source, bin: S.horizon.bin, el: S.horizon.el, lat: S.lat, lon: S.lon }).then(r => r.ok).catch(() => false);
  }
  function bindProfiles() {
    const dlg = $('profDlg'), hint = $('profHint'), tbl = $('profTable');
    async function refresh() {
      if (!window.Sync || !window.Sync.available) { hint.textContent = 'No backend is connected. Run the server (node server/server.js) and open the app from it to save profiles.'; tbl.innerHTML = ''; return; }
      if (!window.Sync.ready()) { hint.textContent = 'Not signed in to the backend. Use the ☁ button at the top.'; tbl.innerHTML = ''; return; }
      hint.textContent = '';
      let r; try { r = await window.Sync.scans.list(); } catch (e) { hint.textContent = 'Could not reach the backend.'; return; }
      if (!r.ok) { hint.textContent = 'Backend refused the request (' + r.status + ').'; return; }
      if (!r.json.length) { tbl.innerHTML = '<tbody><tr><td class="empty" style="cursor:default">Nothing saved yet.</td></tr></tbody>'; return; }
      const srcName = { scan: '📱 live scan', photo: '📷 photo', manual: '✏️ manual' };
      tbl.innerHTML = '<thead><tr><th>Saved</th><th>Name</th><th>Source</th><th>Tallest</th><th></th></tr></thead><tbody>' +
        r.json.map(s => '<tr style="cursor:default"><td>' + new Date(s.createdAt).toLocaleString() + '</td><td>' + esc(s.label) + '</td><td>' + (srcName[s.source] || esc(s.source)) + '</td><td>' + s.maxEl.toFixed(0) + '°</td>' +
          '<td><button data-load="' + s.id + '">Load</button> <button data-del="' + s.id + '">Delete</button></td></tr>').join('') + '</tbody>';
    }
    $('profBtn').addEventListener('click', () => { dlg.showModal(); refresh(); });
    $('profClose').addEventListener('click', () => dlg.close());
    $('profSave').addEventListener('click', async () => {
      const name = $('profName').value.trim() || ('Profile ' + new Date().toLocaleDateString());
      if (!window.Sync || !window.Sync.ready()) { hint.textContent = 'Sign in to the backend first (☁ button).'; return; }
      const ok = await recordProfile('manual', name); hint.textContent = ok ? 'Saved ✓' : 'Could not save.'; if (ok) { $('profName').value = ''; refresh(); }
    });
    tbl.addEventListener('click', async e => {
      const ld = e.target.closest('[data-load]'), dl = e.target.closest('[data-del]');
      if (ld) {
        const r = await window.Sync.scans.get(ld.dataset.load);
        if (r.ok && confirm('Replace your current obstructions with "' + r.json.label + '"?')) { if (mutate(S => { S.horizon = { bin: r.json.bin, el: r.json.el.slice() }; if (r.json.ty) S.horizon.ty = r.json.ty.slice(); if (r.json.tq) S.horizon.tq = r.json.tq.slice(); if (r.json.dp) S.horizon.dp = r.json.dp.slice(); if (r.json.photo) S.horizon.photo = Object.assign({}, r.json.photo); })) dlg.close(); }
      } else if (dl && confirm('Delete this saved profile? (The server keeps it in its trash folder.)')) { await window.Sync.scans.del(dl.dataset.del); refresh(); }
    });
  }

  async function init() {
    bindChart(); bindTools(); bindPhoto(); bindProfiles(); render();
    window.addEventListener('storage', e => { if (e.key === KEY) render(); });
    if (window.Sync) { window.Sync.mountButton($('syncBtn')); await window.Sync.start(); bdropId = null; render(); }
  }
  init();
})();
