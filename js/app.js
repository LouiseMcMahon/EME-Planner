/* EME Planner UI */
(function () {
  'use strict';
  const A = window.Astro, M = window.Model;
  const $ = id => document.getElementById(id);
  const ENV = window.EME_ENV || { key: k => k };
  const STORE_KEY = ENV.key('eme-planner-v1');
  const STEP = 2;                       // analysis step, minutes
  const DAY = 86400000;
  const MAXEL = 75;                     // sky chart top
  const COL = { good: '#3ddc84', ok: '#f0b232', poor: '#ef5b5b', block: '#5b4a45', sunblk: '#9b6bff', sun: '#ffd34d', dx: '#4aa8ff' };
  const GRADE_COL = [COL.good, COL.ok, COL.poor];
  const GRADE_TXT = ['good', 'ok', 'poor'];

  /* ---------------- state ---------------- */
  const defaults = () => ({
    lat: 52.0, lon: -1.0, freq: 144, minEl: 0, margin: 1, sunKeep: 15, days: 14, tz: 'utc',
    horizon: M.makeHorizon(5, 0), stations: [], dxSel: -1, dxMinEl: 0, brush: 10,
    sites: [], activeSite: null, beam: 0, faraday: false, ants: {}, link: { mode: 'jt65a', partner: 'base', bw: 50, snr: 3, pGain: 30, pPw: 500 },
      maxLoss: 3, season: 'auto', lossTable: {}, tagModel: null,
  });
  const cloneHz = h => M.cloneHorizon(h);
  let S = defaults();
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (raw) { S = Object.assign(defaults(), raw); }
  } catch (e) { /* ignore */ }
  // JT65A is the default comparison; settings saved before that default (CW, never chosen by hand) move over to it
  if (S.link && S.link.mode === 'cw' && !S.link.chosen) S.link.mode = 'jt65a';
  const save = () => {
    // keep the active site's stored copy in step with the working profile
    const site = S.activeSite && (S.sites || []).find(s => s.id === S.activeSite);
    if (site) { site.lat = S.lat; site.lon = S.lon; site.horizon = cloneHz(S.horizon); }
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
    if (window.Sync) window.Sync.noteChange();
  };

  let samples = [], passes = [], mutuals = [];
  let startMs = 0;
  let scrubT = Date.now();

  const tzOffset = () => (S.tz === 'local' ? -new Date().getTimezoneOffset() * 60000 : 0);
  const dayStartFor = t => Math.floor((t + tzOffset()) / DAY) * DAY - tzOffset();
  const perDay = () => 1440 / STEP;
  const pad = n => String(n).padStart(2, '0');
  const fmtT = t => { const d = new Date(t + tzOffset()); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); };
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtD = t => { const d = new Date(t + tzOffset()); return DOW[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()]; };
  const fmtDur = ms => { const m = Math.round(ms / 60000); return Math.floor(m / 60) + 'h' + pad(m % 60); };
  const tzLabel = () => (S.tz === 'utc' ? 'UTC' : 'local');
  const dx = () => (S.dxSel >= 0 && S.stations[S.dxSel]) ? S.stations[S.dxSel] : null;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const selDay = () => clamp(Math.floor((scrubT - startMs) / DAY), 0, S.days - 1);

  /* ---------------- compute ---------------- */
  const meFor = (lat, lon,
    horizon) => ({ lat, lon, horizon, margin: S.margin, minEl: S.minEl, maxLoss: S.maxLoss, beam: S.beam || 0, season: S.season, lossTable: S.lossTable, altKm: (S.altM || 0) / 1000 });
  function recompute() {
    startMs = dayStartFor(Date.now());
    const d = dx();
    const me = meFor(S.lat, S.lon, S.horizon);
    samples = M.analyze({ start: startMs, days: S.days, stepMin: STEP, me, dx: d ? { lat: d.lat, lon: d.lon, minEl: S.dxMinEl } : null, freq: S.freq, sunKeep: S.sunKeep });
    passes = M.windows(samples, STEP, s => s.state === 3, S.freq, me);
    mutuals = d ? M.windows(samples, STEP, s => s.mutual, S.freq, me) : [];
    scrubT = clamp(scrubT, startMs, startMs + S.days * DAY - 1);
    renderAll();
  }

  function sampleAt(t) {
    const i = clamp(Math.round((t - startMs) / (STEP * 60000)), 0, samples.length - 1);
    return samples[i];
  }

  /* ---------------- canvas helpers ---------------- */
  function setup(cv, h) {
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 600;
    cv.style.height = h + 'px';
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }
  function stateColor(s) {
    if (s.state === 3) return GRADE_COL[s.grade];
    if (s.state === 2) return COL.sunblk;
    if (s.state === 1) return COL.block;
    return null;
  }
  function hatch(ctx, x, y, w, h, colors) {
    const bg = colors[0], fg = colors[1];
    ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.strokeStyle = fg; ctx.lineWidth = 1; ctx.beginPath();
    for (let k = -h; k < w; k += 6) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); }
    ctx.stroke(); ctx.restore();
  }
  function heatColor(r) {            // r = sky temp relative to cold sky
    const v = clamp(Math.log(r) / Math.log(30), 0, 1);
    return 'hsl(' + Math.round(225 - 225 * v) + ',65%,' + Math.round(17 + 15 * v) + '%)';
  }

  /* ---------------- sky chart ---------------- */
  const sk = { ml: 38, mr: 10, mt: 8, mb: 22, w: 0, h: 0, pw: 0, ph: 0 };
  const skX = az => sk.ml + az / 360 * sk.pw;
  const skY = el => sk.mt + sk.ph * (1 - el / MAXEL);
  const skAz = x => clamp((x - sk.ml) / sk.pw * 360, 0, 359.999);
  const skEl = y => clamp((1 - (y - sk.mt) / sk.ph) * MAXEL, 0, MAXEL);

  // Panorama picture of the active site (if it has one), shown on request behind the noise map
  let skyBd = null, skyBdId = null;
  const SKYPH_KEY = ENV.key('eme-skyphoto');
  function syncSkyPhoto() {
    const ph = S.horizon && S.horizon.photo, row = $('skyPhRow');
    row.style.display = ph ? 'flex' : 'none';
    if (!ph || !$('skyPhoto').checked) { if (!ph) { skyBd = null; skyBdId = null; } return; }
    if (skyBdId === ph.id) return;
    skyBdId = ph.id; skyBd = null;
    window.Backdrop.get(ph).then(b => { if (skyBdId !== ph.id) return; if (b) { skyBd = b; drawSky(); } else skyBdId = null; });
  }
  function updateBeamHint() {
    const lam = 299.792458 / S.freq;
    $('beamHint').textContent = (S.beam > 0 ? 'Sky noise is averaged over a ' + S.beam
      + '° beam (Gaussian, main beam only). ' : 'No beam averaging: the sky is sampled at a single point, which overstates peaks for a real antenna. ') +
      'Rule of thumb: beamwidth ≈ 70 × wavelength / diameter, so a 3 m dish is about ' + Math.round(70 * lam / 3) + '° at this band. Use your antenna\'s published figure if you have it.';
  }
  function drawSky() {
    syncSkyPhoto();
    const cv = $('sky');
    const { ctx, w, h } = setup(cv, clamp(Math.round(cv.clientWidth * 0.36), 260, 460));
    sk.w = w; sk.h = h; sk.pw = w - sk.ml - sk.mr; sk.ph = h - sk.mt - sk.mb;
    ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, w, h);
    const jd = A.julian(scrubT), gm = A.gmstDeg(jd), lst = gm + S.lon;

    // scan photo (if this site has one) under a see-through noise map
    const showPh = !!(skyBd && $('skyPhoto').checked);
    // noise heat map
    const caz = 3, cel = 2.5;
    for (let az = 0; az < 360; az += caz) for (let el = 0; el < MAXEL; el += cel) {
      const eq = A.horizToEq(az + caz / 2, el + cel / 2, S.lat, lst), g = A.eqToGal(eq.ra, eq.dec);
      ctx.fillStyle = heatColor(M.skyRatio(g.l, g.b, S.freq, S.beam));
      ctx.fillRect(skX(az), skY(el + cel), sk.pw * caz / 360 + 1, sk.ph * cel / MAXEL + 1);
    }
    // grid
    ctx.strokeStyle = '#ffffff22'; ctx.fillStyle = '#8b97a6'; ctx.font = '11px system-ui'; ctx.lineWidth = 1;
    ctx.textAlign = 'center';
    for (let az = 0; az <= 360; az += 30) {
      ctx.beginPath(); ctx.moveTo(skX(az), sk.mt); ctx.lineTo(skX(az), sk.mt + sk.ph); ctx.stroke();
      const lbl = { 0: 'N', 90: 'E', 180: 'S', 270: 'W', 360: 'N' }[az];
      ctx.fillText(lbl || az + '°', skX(az), h - 7);
    }
    ctx.textAlign = 'right';
    for (let el = 0; el <= MAXEL; el += 15) {
      ctx.beginPath(); ctx.moveTo(sk.ml, skY(el)); ctx.lineTo(sk.ml + sk.pw, skY(el)); ctx.stroke();
      ctx.fillText(el + '°', sk.ml - 5, skY(el) + 4);
    }
    // galactic plane
    ctx.strokeStyle = '#ff7ad9'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
    let prev = null; ctx.beginPath();
    for (let l = 0; l <= 360; l += 2) {
      const eq = A.galToEq(l, 0), p = A.eqToHoriz(eq.ra, eq.dec, S.lat, lst);
      if (p.el < -1) { prev = null; continue; }
      const x = skX(p.az), y = skY(Math.max(0, p.el));
      if (prev && Math.abs(x - prev.x) < sk.pw / 2) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      prev = { x, y };
    }
    ctx.stroke(); ctx.setLineDash([]);
    const gc = A.galToEq(0, 0), gcp = A.eqToHoriz(gc.ra, gc.dec, S.lat, lst);
    if (gcp.el > 0) {
      ctx.fillStyle = '#ff7ad9'; ctx.textAlign = 'center';
      ctx.beginPath(); ctx.arc(skX(gcp.az), skY(gcp.el), 5, 0, 7); ctx.fill();
      ctx.fillText('Gal. centre', skX(gcp.az), skY(gcp.el) - 9);
    }

    // sun & moon tracks for selected day
    const sd = selDay(), i0 = sd * perDay(), i1 = i0 + perDay();
    const seg = (key, colorFn, width) => {
      for (let i = i0; i < i1 - 1 && i < samples.length - 1; i++) {
        const a = samples[i], b = samples[i + 1];
        if (a.el < -2 && key === 'moon') continue;
        const A_ = key === 'moon' ? { az: a.az, el: a.el } : { az: a.sunAz, el: a.sunEl };
        const B_ = key === 'moon' ? { az: b.az, el: b.el } : { az: b.sunAz, el: b.sunEl };
        if (A_.el < 0 || B_.el < 0 || Math.abs(A_.az - B_.az) > 90) continue;
        ctx.strokeStyle = colorFn(a); ctx.lineWidth = width;
        ctx.beginPath(); ctx.moveTo(skX(A_.az), skY(A_.el)); ctx.lineTo(skX(B_.az), skY(B_.el)); ctx.stroke();
      }
    };
    ctx.setLineDash([2, 3]); seg('sun', () => COL.sun, 2); ctx.setLineDash([]);

    // obstruction mask (drawn over the sky, under the moon so you can see the blocked part of the track)
    const n = S.horizon.el.length;
    if (showPh) {   // the scan photo, cropped to the part below the obstruction line; the sky above stays as the normal noise map
      ctx.save(); ctx.beginPath();
      for (let i = 0; i < n; i++) { const e = S.horizon.el[i];
        if (e > 0) ctx.rect(skX(i * S.horizon.bin), skY(Math.min(e, MAXEL)), skX((i + 1) * S.horizon.bin) - skX(i * S.horizon.bin) + 0.5, skY(0) - skY(Math.min(e, MAXEL))); }
      ctx.clip(); window.Backdrop.draw(ctx, skyBd, { x: sk.ml, y: sk.mt, w: sk.pw, h: sk.ph }, MAXEL, 1); ctx.restore();
    }
    for (let i = 0; i < n; i++) {
      const e = S.horizon.el[i]; if (e <= 0) continue;
      const x0 = skX(i * S.horizon.bin), x1 = skX((i + 1) * S.horizon.bin);
      const ty = S.horizon.ty ? S.horizon.ty[i] : 0;
      // lighter tint over the photo so the picture shows through but you can still tell solid from foliage
      ctx.fillStyle = showPh ? (ty === 2 ? 'rgba(10,90,40,0.30)' : ty === 1 ? 'rgba(90,160,40,0.26)' : 'rgba(8,10,12,0.22)') : ty === 2 ? 'rgba(10,70,38,0.72)' : ty === 1 ? 'rgba(70,120,40,0.62)' : 'rgba(8,10,12,0.78)';
      ctx.fillRect(x0, skY(e), x1 - x0 + 0.5, skY(0) - skY(e));
    }
    ctx.strokeStyle = '#ff9a3c'; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const y = skY(S.horizon.el[i] + 0), x0 = skX(i * S.horizon.bin), x1 = skX((i + 1) * S.horizon.bin);
      if (i === 0) ctx.moveTo(x0, y); else ctx.lineTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.stroke();
    // margin line
    if (S.margin > 0 || S.minEl > 0) {
      ctx.strokeStyle = '#ff9a3c66'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const y = skY(Math.max(S.horizon.el[i] + S.margin, S.minEl)), x0 = skX(i * S.horizon.bin), x1 = skX((i + 1) * S.horizon.bin);
        if (i === 0) ctx.moveTo(x0, y); else ctx.lineTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.stroke(); ctx.setLineDash([]);
    }

    // moon track
    seg('moon', s => stateColor(s) || '#666', 4);
    // markers
    const cur = sampleAt(scrubT);
    if (cur.sunEl > -3) {
      const x = skX(cur.sunAz), y = skY(Math.max(0, cur.sunEl));
      ctx.strokeStyle = '#ffd34d99'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(x, y, Math.min(sk.pw / 2, S.sunKeep / Math.max(0.2, Math.cos(clamp(cur.sunEl, 0, 80) * Math.PI / 180)) * sk.pw / 360),
        S.sunKeep * sk.ph / MAXEL, 0, 0, 7); ctx.stroke();
      ctx.fillStyle = COL.sun; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill();
    }
    if (cur.el > -3) {
      const x = skX(cur.az), y = skY(Math.max(0, cur.el));
      ctx.fillStyle = '#e9edf2'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 8, 0, 7); ctx.fill(); ctx.stroke();
      if (cur.state === 1) { ctx.strokeStyle = '#ef5b5b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 6, y - 6);
        ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke(); }
    }
    ctx.strokeStyle = '#2b3440'; ctx.lineWidth = 1; ctx.strokeRect(sk.ml, sk.mt, sk.pw, sk.ph);
    if ($('skyLabels').checked) drawSkyFeatures(ctx, lst);
  }

  // Named hot sources and the coldest patches, placed where they are in the sky at the scrubbed time
  const SKYLAB_KEY = ENV.key('eme-skylabels');
  function featurePositions(lst) {
    const out = [];
    for (const f of window.SkyFeatures.list) {
      if (f.id === 'sgra') continue;                                  // already marked on the chart as "Gal. centre"
      const eq = f.l !== undefined ? A.galToEq(f.l, f.b) : { ra: f.ra, dec: f.dec };
      const p = A.eqToHoriz(eq.ra, eq.dec, S.lat, lst); if (p.el >= 0) out.push({ f, az: p.az, el: p.el, cold: false });
    }
    M.hotSpots(3, 14, 8).forEach((c, i) => { if (c.l > 20 && c.l < 40 && c.b > 12) return; const eq = A.galToEq(c.l, c.b),
      p = A.eqToHoriz(eq.ra, eq.dec, S.lat, lst);
      if (p.el >= 0) out.push({ f: { name: 'Bright patch ' + (i + 1) + ' (' + Math.round(c.t) + ' K at 408 MHz)', short: 'bright ' + (i + 1), note: '', inMap: true, kind: 'hot' },
        az: p.az, el: p.el, cold: false }); });
    M.coldSpots(3, 25).forEach((c, i) => { const eq = A.galToEq(c.l, c.b), p = A.eqToHoriz(eq.ra, eq.dec, S.lat, lst);
      if (p.el >= 0) out.push({ f: { name: 'Cold patch ' + (i + 1) + ' (' + Math.round(c.t) + ' K at 408 MHz)', short: 'cold ' + (i + 1),
        note: 'One of the three coldest patches in the map (galactic l ' + c.l.toFixed(0) + '\u00b0, b ' + c.b.toFixed(0) + '\u00b0). Unnamed; found from the data.', inMap: true },
          az: p.az, el: p.el, cold: true }); });
    return out;
  }
  function featureHint(az, el, lst) {
    if (!$('skyLabels').checked) return '';
    let best = null, bd = 4;   // within 4 degrees of the pointer
    for (const p of featurePositions(lst)) { const d = Math.hypot((p.az - az) * Math.cos(el * Math.PI / 180), p.el - el); if (d < bd) { bd = d; best = p; } }
    return best ? '  \u00b7  ' + best.f.name + (best.f.kind === 'hot' && !best.f.inMap ? ' (not in map data)' : '') : '';
  }
  function drawSkyFeatures(ctx, lst) {
    ctx.save(); ctx.font = '11px system-ui'; ctx.textBaseline = 'middle'; const boxes = [];
    for (const p of featurePositions(lst)) {
      const x = skX(p.az), y = skY(p.el), left = x > sk.ml + sk.pw - 70, w = ctx.measureText(p.f.short).width, tx = left ? x - 8 - w : x + 8;
      const box = { x0: tx - 2, x1: tx + w + 2, y0: y - 7, y1: y + 7 }; if (boxes.some(b => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) continue;
      boxes.push(box);
      ctx.lineWidth = 2; ctx.strokeStyle = '#0b0e13'; ctx.fillStyle = p.cold ? '#7fe0ff' : '#ffb347';
      ctx.beginPath(); if (p.cold) { ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 5); ctx.lineTo(x - 5, y); ctx.closePath(); } else ctx.arc(x, y, 4, 0, 7);
      if (!p.cold && !p.f.inMap) { ctx.stroke(); ctx.lineWidth = 1.6; ctx.strokeStyle = '#ffb347'; ctx.stroke(); } else { ctx.stroke(); ctx.fill(); }
      ctx.textAlign = left ? 'right' : 'left'; ctx.lineWidth = 3; ctx.strokeStyle = '#0b0e13'; ctx.strokeText(p.f.short, left ? x - 8 : x + 8, y);
      ctx.fillText(p.f.short, left ? x - 8 : x + 8, y);
    }
    ctx.restore();
    // Radio loop outlines (Loops I-IV, Berkhuijsen et al. 1971)
    ctx.save(); ctx.strokeStyle = 'rgba(255,179,71,.7)'; ctx.lineWidth = 1.5; ctx.setLineDash([2, 4]);
    for (const lp of window.SkyFeatures.loops) {
      const l0 = lp.l * Math.PI / 180, b0 = lp.b * Math.PI / 180, r = lp.radius * Math.PI / 180; let prev = null; ctx.beginPath();
      for (let t = 0; t <= 360; t += 3) {
        const th = t * Math.PI / 180, b = Math.asin(Math.sin(b0) * Math.cos(r) + Math.cos(b0) * Math.sin(r) * Math.cos(th)), l = l0
          + Math.atan2(Math.sin(th) * Math.sin(r) * Math.cos(b0), Math.cos(r) - Math.sin(b0) * Math.sin(b));
        const eq = A.galToEq(((l * 180 / Math.PI) % 360 + 360) % 360, b * 180 / Math.PI), p = A.eqToHoriz(eq.ra, eq.dec, S.lat, lst);
        if (p.el < 0) { prev = null; continue; }
        const x = skX(p.az), y = skY(p.el); if (prev && Math.abs(x - prev.x) < sk.pw / 2) ctx.lineTo(x, y); else ctx.moveTo(x, y); prev = { x, y };
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- day detail ---------------- */
  function drawDetail() {
    const cv = $('detail');
    const { ctx, w, h } = setup(cv, 230);
    const ml = 38, mr = 10, mt = 8, mb = 22, pw = w - ml - mr, ph = h - mt - mb;
    const X = f => ml + f * pw, Y = el => mt + ph * (1 - el / MAXEL);
    ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff1a'; ctx.fillStyle = '#8b97a6'; ctx.font = '11px system-ui'; ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    for (let el = 0; el <= MAXEL; el += 15) { ctx.beginPath(); ctx.moveTo(ml, Y(el)); ctx.lineTo(ml + pw, Y(el)); ctx.stroke(); ctx.fillText(el + '°', ml - 5, Y(el) + 4); }
    for (let hr = 0; hr <= 24; hr += 3) { ctx.textAlign = hr === 24 ? 'right' : 'center'; ctx.beginPath(); ctx.moveTo(X(hr / 24), mt);
      ctx.lineTo(X(hr / 24), mt + ph); ctx.stroke(); ctx.fillText(hr === 24 ? '24:00' : pad(hr) + ':00', X(hr / 24), h - 7); }
    const sd = selDay(), i0 = sd * perDay(), cnt = perDay();
    const fx = i => X((i - i0) / cnt);
    // obstruction ceiling at the Moon's azimuth
    ctx.beginPath(); ctx.moveTo(X(0), Y(0));
    for (let i = i0; i < i0 + cnt; i++) ctx.lineTo(fx(i), Y(Math.max(0, samples[i].ceiling)));
    ctx.lineTo(X(1), Y(0)); ctx.closePath(); ctx.fillStyle = '#5b4a4566'; ctx.fill();
    ctx.strokeStyle = '#ff9a3c'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = i0; i < i0 + cnt; i++) { const y = Y(Math.max(0, samples[i].ceiling)); if (i === i0) ctx.moveTo(fx(i), y); else ctx.lineTo(fx(i), y); }
    ctx.stroke();
    // sun
    ctx.strokeStyle = COL.sun + 'aa'; ctx.setLineDash([2, 3]); ctx.lineWidth = 1.5; ctx.beginPath(); let st = false;
    for (let i = i0; i < i0 + cnt; i++) { const e = samples[i].sunEl; if (e < 0) { st = false; continue; } if (!st) { ctx.moveTo(fx(i), Y(e)); st = true; } else ctx.lineTo(fx(i), Y(e)); }
    ctx.stroke(); ctx.setLineDash([]);
    // dx moon elevation
    if (dx()) {
      ctx.strokeStyle = COL.dx; ctx.lineWidth = 1.5; ctx.beginPath(); st = false;
      for (let i = i0; i < i0 + cnt; i++) { const e = samples[i].dxEl; if (e < 0) { st = false; continue; } if (!st) { ctx.moveTo(fx(i), Y(e)); st = true; } else ctx.lineTo(fx(i), Y(e)); }
      ctx.stroke();
    }
    // moon
    for (let i = i0; i < i0 + cnt - 1; i++) {
      const a = samples[i], b = samples[i + 1]; if (a.el < 0 && b.el < 0) continue;
      ctx.strokeStyle = stateColor(a) || '#777'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(fx(i), Y(Math.max(0, a.el))); ctx.lineTo(fx(i + 1), Y(Math.max(0, b.el))); ctx.stroke();
    }
    // scrub line
    const f = (scrubT - startMs - sd * DAY) / DAY;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X(f), mt); ctx.lineTo(X(f), mt + ph); ctx.stroke();
    ctx.strokeStyle = '#2b3440'; ctx.strokeRect(ml, mt, pw, ph);
    ctx.textAlign = 'left'; ctx.fillStyle = '#8b97a6';
    ctx.fillText('Moon (coloured by state)  ·  orange = your obstruction + margin at the Moon\'s azimuth  ·  dotted = Sun'
      + (dx() ? '  ·  blue = Moon at ' + dx().name : ''), ml + 6, mt + 12);
  }

  /* ---------------- timeline ---------------- */
  const TL = { ml: 92, mr: 10, mt: 18, rowH: 34, w: 0 };
  function drawTimeline() {
    const cv = $('timeline');
    const h = TL.mt + S.days * TL.rowH + 4;
    const { ctx, w } = setup(cv, h);
    TL.w = w; const pw = w - TL.ml - TL.mr, X = f => TL.ml + f * pw;
    ctx.fillStyle = '#0b0e13'; ctx.fillRect(0, 0, w, h);
    ctx.font = '11px system-ui'; ctx.fillStyle = '#8b97a6'; ctx.textAlign = 'center';
    for (let hr = 0; hr <= 24; hr += 3) ctx.fillText(pad(hr % 24), X(hr / 24), 12);
    const d = dx(), cnt = perDay(), selD = selDay();
    for (let day = 0; day < S.days; day++) {
      const y = TL.mt + day * TL.rowH;
      if (day === selD) { ctx.fillStyle = '#1d2a3a'; ctx.fillRect(0, y, w, TL.rowH); }
      ctx.fillStyle = day === selD ? '#fff' : '#aab6c5'; ctx.textAlign = 'left'; ctx.font = '12px system-ui';
      ctx.fillText(fmtD(startMs + day * DAY), 8, y + 20);
      const bw = pw / cnt + 0.6;
      for (let k = 0; k < cnt; k++) {
        const s = samples[day * cnt + k], x = X(k / cnt);
        if (s.state === 1) hatch(ctx, x, y + 4, bw, 14, ['#2a2220', '#5b4a45']);
        else if (s.state === 2) { ctx.fillStyle = COL.sunblk; ctx.fillRect(x, y + 4, bw, 14); }
        else if (s.state === 3) { ctx.fillStyle = GRADE_COL[s.grade]; ctx.fillRect(x, y + 4, bw, 14); if (s.loss > 0) { ctx.fillStyle = '#1f6b3a'; ctx.fillRect(x, y + 4, bw, 4); } }
        if (d) {
          ctx.fillStyle = s.mutual ? '#fff' : (s.dxEl >= S.dxMinEl ? COL.dx : '#1a212b');
          ctx.fillRect(x, y + 20, bw, s.mutual ? 8 : 5);
        }
      }
      ctx.strokeStyle = '#ffffff12'; ctx.beginPath(); ctx.moveTo(0, y + TL.rowH); ctx.lineTo(w, y + TL.rowH); ctx.stroke();
    }
    ctx.strokeStyle = '#ffffff14';
    for (let hr = 0; hr <= 24; hr += 3) { ctx.beginPath(); ctx.moveTo(X(hr / 24), TL.mt); ctx.lineTo(X(hr / 24), h); ctx.stroke(); }
    // scrub marker
    const f = (scrubT - startMs - selD * DAY) / DAY, y = TL.mt + selD * TL.rowH;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(f), y); ctx.lineTo(X(f), y + TL.rowH); ctx.stroke();
    ctx.lineWidth = 1;
    // now marker
    const nowF = (Date.now() - startMs) / DAY, nd = Math.floor(nowF);
    if (nd >= 0 && nd < S.days) { ctx.fillStyle = '#4aa8ff'; ctx.beginPath(); const nx = X(nowF - nd), ny = TL.mt + nd * TL.rowH;
      ctx.moveTo(nx - 4, ny); ctx.lineTo(nx + 4, ny); ctx.lineTo(nx, ny + 6); ctx.fill(); }
  }

  /* ---------------- tables ---------------- */
  function chip(g) { return '<span class="chip g' + g + '">' + GRADE_TXT[g] + '</span>'; }
  function fmtHz(x) { return (x >= 0 ? '+' : '−') + Math.abs(Math.round(x)) + ' Hz'; }
  function azName(az) { return ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(az / 22.5) % 16]; }
  function table(el, list, mutual) {
    if (!list.length) { el.innerHTML = '<tbody><tr><td class="empty" style="cursor:default">'
      + (mutual ? 'No mutual windows in this period with the current rules.' : 'No usable windows in this period. Check the obstruction profile, minimum elevation and Sun keep-out.')
        + '</td></tr></tbody>'; return; }
    let html = '<thead><tr><th>Date</th><th>' + tzLabel() + ' start</th><th>End</th><th>Length</th><th>Peak el / az</th>' + (mutual ? '<th>DX peak el</th>' : '') +
      '<th>Sky temp</th><th>Noise</th><th>Foliage loss</th><th>Sun sep (min)</th><th>Doppler start → end</th><th>Path loss</th></tr></thead><tbody>';
    let lastDay = null;
    list.forEach((p, idx) => {
      const day = fmtD(p.t0);
      if (day !== lastDay) { html += '<tr class="daysep"><td colspan="' + (mutual ? 12 : 11) + '">' + day + '</td></tr>'; lastDay = day; }
      html += '<tr data-t="' + p.peakT + '"><td>' + day + '</td><td>' + fmtT(p.t0) + '</td><td>' + fmtT(p.t1) + '</td><td>' + fmtDur(p.dur) + '</td>' +
        '<td>' + p.maxEl.toFixed(0) + '° / ' + Math.round(p.peakAz) + '° ' + azName(p.peakAz) + '</td>' + (mutual ? '<td>' + p.dxPeak.toFixed(0) + '°</td>' : '') +
        '<td>' + Math.round(p.tmin) + '–' + Math.round(p.tmax) + ' K</td><td>' + chip(p.grade) + ' ' + p.ratio.toFixed(1) + '×</td><td>'
          + (p.maxLoss > 0 ? '≤ ' + p.maxLoss.toFixed(1) + ' dB' : '–') + '</td>' +
        '<td>' + p.sepMin.toFixed(0) + '°</td><td>' + fmtHz(p.dop0) + ' → ' + fmtHz(p.dop1) + '</td><td>' + (p.plDb >= 0 ? '+' : '') + p.plDb.toFixed(1) + ' dB</td></tr>';
    });
    el.innerHTML = html + '</tbody>';
  }

  /* ---------------- now card ---------------- */
  /* ---------------- antennas and link budget ---------------- */
  const antFor = () => { S.ants = S.ants || {}; return S.ants[S.freq] || (S.ants[S.freq] = {}); };
  const antOk = a => a && Number.isFinite(a.gain) && a.pw > 0;
  function renderAnt() {
    const a = (S.ants || {})[S.freq] || {}, set = (id, v) => { $(id).value = v === undefined || v === null ? '' : v; };
    $('antBand').textContent = '\u2014 ' + S.freq + ' MHz'; set('antGain', a.gain); set('antPw', a.pw); set('antTx', a.txLoss); set('antRx', a.rxLoss); set('antNf', a.nf);
    $('dish').value = a.dish || ''; set('antH', a.hM); set('antPe', a.pointErr); $('antPol').value = polOf(a, S.freq);
    const b = Link.BASE[Link.nearestBand(S.freq, Link.BASE)], nb = Link.nearestBand(S.freq, Link.BASE);
    const who = b.src === 'w5lua' ? 'from W5LUA\u2019s 2021 EME talk (gain and beam ours, see Data & sources)' : 'per the ARRL Handbook';
    $('antHint').textContent = (nb !== S.freq && Math.abs(Math.log(nb / S.freq)) > 0.1 ? 'No published typical station found for '
      + S.freq + ' MHz; the nearest is ' : 'Typical station on ') + nb + ' MHz ' + who + ': ' + b.ant + ', ' + b.gain + ' dBi, '
        + b.hpbw + '\u00b0, ' + b.pw + ' W, receiver noise ' + Link.NOISE[nb].tr + ' K.'
          + (a.dish ? ' Gain was set from the dish size (55% efficient, Handbook eq. 11); overwrite it if you know better.' : '');
  }
  function bindLink() {
    document.addEventListener('click', e => { if (e.target && e.target.id === 'faraBtn') { S.faraday = true; save(); renderLink(); } });
    const fld = (id, key) => $(id).addEventListener('change',
      () => { const v = parseFloat($(id).value); const a = antFor(); if (isNaN(v)) delete a[key]; else a[key] = v; save(); renderLink(); });
    fld('antGain', 'gain'); fld('antPw', 'pw'); fld('antTx', 'txLoss'); fld('antRx', 'rxLoss'); fld('antNf', 'nf'); fld('antH', 'hM'); fld('antPe', 'pointErr');
    $('antPol').addEventListener('change', () => { antFor().pol = $('antPol').value; save(); renderLink(); });
    const wxf = (id, key) => $(id).addEventListener('change',
      () => { const v = parseFloat($(id).value); S.wx = S.wx || {}; if (isNaN(v) || v < 0) delete S.wx[key]; else S.wx[key] = v; save(); renderLink(); });
    wxf('wxRain', 'rain'); wxf('wxCloud', 'cloud'); wxf('wxRainH', 'rainH');
    // station height changes refraction, so the Moon track is recomputed; ground type and roughness only change the link budget
    $('altM').addEventListener('change', () => { const v = parseFloat($('altM').value); S.altM = isNaN(v) ? 0 : Math.max(-400, Math.min(6000, v)); save(); recompute(); });
    $('ground').addEventListener('change', () => { S.ground = $('ground').value; save(); renderLink(); });
    $('roughM').addEventListener('change', () => { const v = parseFloat($('roughM').value); S.roughM = isNaN(v) || v < 0 ? 0 : v; save(); renderLink(); });
    $('antBase').addEventListener('click', () => {
      const nb = Link.nearestBand(S.freq, Link.BASE), b = Link.BASE[nb], a = antFor();
      a.gain = b.gain; a.pw = b.pw; a.beam = b.hpbw; a.txLoss = 0; a.rxLoss = 0; a.nf = +Link.nfFromTr(Link.NOISE[nb].tr).toFixed(2);
      delete a.dish; S.beam = b.hpbw >= 2 ? Math.round(b.hpbw) : +b.hpbw.toFixed(2); save(); renderStatic(); recompute();
    });
    $('lkMode').innerHTML = Link.MODES.map(m => '<option value="' + m.id + '">' + m.name + '</option>').join('');
    const lk = () => { S.link = Object.assign({ mode: 'jt65a', partner: 'base', bw: 50, snr: 3, pGain: 30, pPw: 500 }, S.link); return S.link; };
    $('lkMode').addEventListener('change', () => { lk().mode = $('lkMode').value; lk().chosen = true; save(); renderLink(); });
    $('lkPartner').addEventListener('change', () => { lk().partner = $('lkPartner').value; save(); renderLink(); });
    for (const [id, key] of [['lkPGain', 'pGain'], ['lkPPw', 'pPw'], ['lkBw', 'bw'], ['lkSnr', 'snr']]) $(id).addEventListener('change',
      () => { const v = parseFloat($(id).value); if (!isNaN(v)) { lk()[key] = v; save(); renderLink(); } });
  }
  // Faraday rotation prototype: opt-in, needs the backend to fetch NOAA's global maps (nothing about you is sent)
  const ion = { io: null, busy: false, msg: '' };
  async function loadIono() {
    if (ion.busy || ion.io) return; ion.busy = true; ion.msg = 'Loading global ionosphere maps through your backend\u2026'; renderLink();
    try { const r = await window.Sync.iono(); if (r.ok && r.json && r.json.maps) { ion.io = new Faraday.Iono(r.json); ion.msg = ''; } else ion.msg = 'Could not get ionosphere data'
      + (r.json && r.json.error ? ': ' + r.json.error : r.status === 401 ? ': sign in to the backend first' : '') + '.'; }
    catch (e) { ion.msg = 'The backend is not reachable, so there is no ionosphere data.'; }
    ion.busy = false; renderLink();
  }
  function faradayHtml(cur, chip, f2) {
    if (!S.faraday) return '<div class="hint"><button id="faraBtn" type="button">Estimate Faraday rotation (prototype)</button> Fetches NOAA\u2019s public global ionosphere maps through your own backend; nothing about you or your location is sent.</div>';
    if (!ion.io) { setTimeout(loadIono, 0); return '<div class="hint">' + (ion.msg || 'Loading ionosphere maps\u2026') + '</div>'; }
    const r = Faraday.rotation(ion.io, { lat: S.lat, lon: S.lon, az: cur.az, el: cur.el }, cur.t, S.freq);
    if (!r) return '<div class="hint">Faraday rotation: the Moon is too low for an estimate.</div>';
    const r2 = Faraday.rotation(ion.io, { lat: S.lat, lon: S.lon, az: cur.az, el: cur.el }, cur.t + 1800000, S.freq),
      r1 = Faraday.rotation(ion.io, { lat: S.lat, lon: S.lon, az: cur.az, el: cur.el }, cur.t - 1800000, S.freq), rate = r1 && r2 ? (r2.deg - r1.deg) : null;
    const turns = Math.abs(r.deg) / 360, mins = rate && Math.abs(rate) > 0.5 ? Math.round(45 / Math.abs(rate) * 60) : null;
    return '<div class="stats">' +
      chip('Faraday rotation (prototype)', Math.round(r.deg) + '\u00b0', (turns >= 1 ? turns.toFixed(1) + ' turns \u00b7 ' : '')
        + 'one way; your own echo is twice that. ' + (r.real ? 'From the latest NOAA map.' : 'Estimated from the same time of day in the last 24 h (persistence), not a forecast.'),
          Math.abs(r.deg) < 15 ? 'good' : Math.abs(r.deg) < 90 ? 'ok' : 'poor') +
      chip('Rotation rate', rate === null ? '\u2014' : (rate >= 0 ? '+' : '\u2212') + Math.abs(rate).toFixed(0) + '\u00b0/h',
        mins ? 'a fixed linear antenna drifts 45\u00b0 (3 dB) in about ' + (mins >= 120 ? (mins / 60).toFixed(1) + ' h' : mins + ' min') : 'slow') +
      chip('Ionosphere on the ray', r.vTecu.toFixed(0) + ' TECU', 'vertical; ' + r.slantTecu.toFixed(0) + ' slant at ' + r.pierceLat.toFixed(0)
        + '\u00b0 lat; field along ray ' + r.bparUT.toFixed(0) + ' \u00b5T') +
      '</div><div class="hint">Prototype, not checked against measurements: thin-shell approximation with NOAA GloTEC and WMM2025. Rotation scales as 1/frequency\u00b2, so it is 9 times smaller at 432 than at 144 MHz and about 1/80 of 144 MHz at 1296. Circular polarisation or a steerable feed avoids the loss. <a href="data.html#faraday">How this works</a>.</div>';
  }
  function renderLink() {
    if (!samples || !samples.length) return;
    const lk = Object.assign({ mode: 'jt65a', partner: 'base', bw: 50, snr: 3, pGain: 30, pPw: 500 }, S.link), out = $('linkOut');
    $('lkMode').value = lk.mode; $('lkPartner').value = lk.partner; $('lkPGain').value = lk.pGain; $('lkPPw').value = lk.pPw; $('lkBw').value = lk.bw; $('lkSnr').value = lk.snr;
    $('lkCustomRow').style.display = lk.partner === 'custom' ? '' : 'none'; $('lkCustomMode').style.display = lk.mode === 'custom' ? '' : 'none';
    const mode = lk.mode === 'custom' ? { name: 'Custom', bw: lk.bw, snr: lk.snr } : Link.MODES.find(m => m.id === lk.mode), cur = sampleAt(scrubT), a = (S.ants || {})[S.freq];
    const f2 = v => (v >= 0 ? '+' : '\u2212') + Math.abs(v).toFixed(1), cls = m => m >= 3 ? 'good' : m >= 0 ? 'ok' : 'poor';
    const chip = (k, v, sub, c) => '<div class="stat"><div class="k">' + k + '</div><div class="v" style="' + (c ? 'color:var(--' + c + ')' : '')
      + '">' + v + '</div><div class="s">' + (sub || '&nbsp;') + '</div></div>';
    if (!antOk(a)) { out.innerHTML = '<div class="hint">Enter your antenna gain and transmit power for <b>' + S.freq
      + ' MHz</b> in &ldquo;My antenna &amp; radio&rdquo;, or press &ldquo;Fill with the Handbook&rsquo;s typical station&rdquo;. Nothing is calculated until you do, because no default would be your station.</div>';
      return; }
    const ex = linkExtras(S.freq, cur, a), xs = ex.extraK;
    const sysT = (f, ant,
      skyK) => Link.systemTemp({ f, skyK, beam: ant.beam || 0, dKm: cur.d, nf: ant.nf || 0, rxLoss: ant.rxLoss || 0, el: Math.max(0, cur.el),
        moonPhase: A.moonPhaseAfterFull(A.julian(cur.t)), extraK: xs });
    // gas absorption (ITU-R P.676, js/atmos.js) on the way through the atmosphere: twice at your end for your own echo, once at each end for a QSO.
    // The partner's Moon elevation is the DX station's when one is selected and the Moon is up there, otherwise 30 deg (ours).
    const jdA = A.julian(cur.t), gmA = A.gmstDeg(jdA), dxTopo = dx() ? A.topo(A.moonVec(jdA), gmA, dx().lat, dx().lon) : null;
    const dxEl = dxTopo ? dxTopo.el + A.refractionDeg(dxTopo.el, 0) : 30;
    const aMe = Atmos.slantDb(S.freq, Math.max(0, cur.el)), aDx = Atmos.slantDb(S.freq, dxEl > 0 ? dxEl : 30);
    const me = sysT(S.freq, a, cur.T), L = Link.pathLossDb(S.freq, cur.d), bw = mode.bw;
    const nb = Link.nearestBand(S.freq, Link.BASE), pg = lk.partner === 'base' ? Link.BASE[nb].gain : lk.pGain,
      pp = lk.partner === 'base' ? Link.BASE[nb].pw : lk.pPw, pTs = Link.NOISE[Link.nearestBand(S.freq)].ts;
    // The rough, rotating Moon (js/echo.js): beams narrower than the Moon miss the echo from near the limb, and libration spreads
    // the echo in frequency, so a receiver narrower than the spread collects only part of it.
    const ec = echoLosses(S.freq, cur, a, lk.partner === 'base' ? null : pg, bw);
    // Polarisation (js/prop.js polMismatch): fixed linear antennas at both ends (the partner is assumed to use the same kind as you) lose
    // cos^2 of the net rotation, which differs by direction: spatial offset with the selected DX station plus Faraday rotation at both ends.
    const pol = ex.pol, linFixed = pol === 'h' || pol === 'v';
    let far = null;
    if (S.faraday && ion.io) {
      const rMe = Faraday.rotation(ion.io, { lat: S.lat, lon: S.lon, az: cur.az, el: cur.el }, cur.t, S.freq);
      const rDx = dxTopo && rMe ? Faraday.rotation(ion.io, { lat: dx().lat, lon: dx().lon, az: dxTopo.az, el: dxEl }, cur.t, S.freq) : null;
      far = { me: rMe ? rMe.deg : 0, dx: rDx ? rDx.deg : 0, meOk: !!rMe, dxOk: !!rDx };
    }
    const delta = dx() ? Link.spatialOffsetDeg(A.moonVec(jdA), gmA, S.lat, S.lon, dx().lat, dx().lon) : 0;
    const mm = Prop.polMismatch(delta, far ? far.me : 0, far ? far.dx : 0);
    const plE = linFixed ? Link.polLossDb(mm.echo) : 0, plOut = linFixed ? Link.polLossDb(mm.toPartner) : 0, plIn = linFixed ? Link.polLossDb(mm.fromPartner) : 0;
    // your end only: ground reflection (+ is a gain), rain and cloud, pointing. Each counts twice for your own echo and once on a QSO path.
    const mine = ex.gDb - ex.wxDb - ex.point;
    const echo = Link.snrDb({ pt: a.pw, gt: a.gain, txLoss: a.txLoss, gr: a.gain, rxLoss: a.rxLoss, f: S.freq, dKm: cur.d }, me.ts, bw) - 2 * aMe - ec.beamE - ec.spreadE
      + 2 * mine - plE, echoM = echo - mode.snr;
    const iHear = Link.rxPowerDbw({ pt: pp, gt: pg, gr: a.gain, rxLoss: a.rxLoss, f: S.freq, dKm: cur.d }) - Link.noiseDbw(me.ts, bw) - aMe - aDx - ec.beamP - ec.spreadP
      + mine - plIn, theyHear = Link.rxPowerDbw({ pt: a.pw, gt: a.gain, txLoss: a.txLoss, gr: pg, f: S.freq, dKm: cur.d }) - Link.noiseDbw(pTs, bw) - aMe - aDx - ec.beamP - ec.spreadP
        + mine - plOut;
    const mIn = iHear - mode.snr, mOut = theyHear - mode.snr, ok = mIn >= 0 && mOut >= 0;
    const need = mode.snr + Link.noiseDbw(me.ts, bw) + L + aMe + aDx + ec.beamP + ec.spreadP - mine + plIn - (a.gain - (a.rxLoss || 0)), needW = 10 ** ((need - pg) / 10);
    // fading of the libration-spread echo over one decode (js/prop.js): shown as an allowance, not taken off the margins
    const fadeN = Prop.looks(ec.w50E * 2 * ec.f0E, mode.txS || 1), fade = Prop.fadeAllowanceDb(fadeN, 0.9);
    let polChip = '';
    if (linFixed && (dx() || far)) {
      const why = [dx() ? 'spatial offset ' + Math.abs(delta).toFixed(0) + '° with ' + esc(dx().name)
        + (dxTopo && dxTopo.el > 0 ? '' : ' (Moon below their horizon now)') : 'no DX station selected, so no spatial offset',
        far ? 'Faraday ' + Math.round(far.me) + '° at your end'
          + (dx() ? (far.dxOk ? ', ' + Math.round(far.dx)
            + '° at theirs' : ', theirs not estimated (Moon too low there)') : '') : 'Faraday not included (press the button below to estimate it)'].join('; ');
      polChip = chip('Polarisation', plIn.toFixed(1) + ' / ' + plOut.toFixed(1) + ' dB', 'you hear them / they hear you (net '
        + Math.abs(mm.fromPartner).toFixed(0) + '° / ' + Math.abs(mm.toPartner).toFixed(0) + '°)' + (far ? '; your echo ' + plE.toFixed(1) + ' dB' : '')
          + '. ' + why + '; included in the margins. A rotatable, dual or circular antenna avoids it.', Math.max(plIn, plOut) < 1 ? 'good' : Math.max(plIn, plOut) < 3 ? 'ok' : 'poor');
    }
    let groundChip = '';
    if (S.ground && a.hM > 0) {
      if (cur.el <= 0) groundChip = '';
      else if (ex.groundBlocked) groundChip = chip('Ground reflection', 'not used', 'your obstruction profile is ' + cur.hz.toFixed(1)
        + '° high toward the Moon, so the ground in front is not taken as open (over ' + GROUND_OPEN_DEG + '°)');
      else if (ex.ground && (Math.abs(ex.gDb) >= 0.05 || ex.groundK >= 0.5)) groundChip = chip('Ground reflection', f2(ex.gDb)
        + ' dB each way', Prop.GROUNDS[S.ground].name + ', antenna ' + a.hM + ' m up: first lobe at ' + ex.ground.lobeDeg.toFixed(1)
          + '°, reflection about ' + (ex.ground.reflKm >= 1 ? ex.ground.reflKm.toFixed(1) + ' km' : Math.round(ex.ground.reflKm * 1000) + ' m')
            + ' out; ' + (2 * ex.gDb >= 0 ? '+' : '−') + Math.abs(2 * ex.gDb).toFixed(1) + ' dB on your echo; ground noise +'
              + ex.groundK.toFixed(0) + ' K; included in the margins', ex.gDb >= 0 ? 'good' : ex.gDb > -3 ? 'ok' : 'poor');
    }
    const wxChip = ex.wxDb >= 0.05 ? chip('Rain and cloud', (2 * ex.wxDb).toFixed(1) + ' dB echo', (ex.rainDb >= 0.05 ? 'rain ' + ex.rainDb.toFixed(1) + ' dB' : '')
      + (ex.rainDb >= 0.05 && ex.cloudDb >= 0.05 ? ', ' : '') + (ex.cloudDb >= 0.05 ? 'cloud ' + ex.cloudDb.toFixed(1) + ' dB' : '')
        + ' each way at your end, +' + Math.round(ex.wxK) + ' K noise; the partner’s weather is not known; included in the margins',
          ex.wxDb < 0.5 ? 'good' : ex.wxDb < 2 ? 'ok' : 'poor') : '';
    const ptChip = ex.point >= 0.05 ? chip('Pointing error', (2 * ex.point).toFixed(1) + ' dB echo', (a.pointErr) + '° off a '
      + fmtBeam(ex.beam) + ' beam: ' + ex.point.toFixed(1) + ' dB each way; included in the margins', ex.point < 0.5 ? 'good' : ex.point < 1.5 ? 'ok' : 'poor') : '';
    const fadeChip = chip('Fading', '−' + fade.toFixed(1) + ' dB', 'to cover 90% of ' + (mode.txS >= 10 ? mode.txS + ' s transmissions' : '1 s of listening')
      + ' (about ' + (fadeN >= 10 ? Math.round(fadeN) : fadeN.toFixed(1)) + ' independent fades); margins then ' + f2(mIn - fade)
        + ' / ' + f2(mOut - fade) + ' dB. Not taken off the margins above', fade < 1 ? 'good' : fade < 3 ? 'ok' : 'poor');
    const blocked = cur.state !== 3 ? '<div class="hint">The Moon is not usable from your site at this moment ('
      + (cur.el < 0 ? 'below the horizon' : 'blocked, or too close to the Sun') + '). The figures below are for the Moon’s position at this time.</div>' : '';
    const adv = Link.Q65_ADVICE[S.freq], advMode = adv && Link.MODES.find(m => m.id === adv);
    out.innerHTML = blocked + '<div class="stats">' +
      chip('Your echo', f2(echoM) + ' dB', 'SNR ' + echo.toFixed(1) + ' dB in ' + bw + ' Hz; ' + (echoM >= 0 ? 'you can hear yourself' : 'you cannot hear your own echo'), cls(echoM)) +
      chip('You hear partner', f2(mIn) + ' dB', 'partner ' + pp + ' W into ' + pg + ' dBi', cls(mIn)) +
      chip('Partner hears you', f2(mOut) + ' dB', 'assuming their Ts is ' + pTs + ' K', cls(mOut)) +
      polChip + groundChip + wxChip + ptChip +
      (aMe >= 0.05 ? chip('Atmosphere', (2 * aMe).toFixed(1) + ' dB echo', 'gas absorption at ' + Math.max(0, cur.el).toFixed(0)
        + '° elevation, ' + aMe.toFixed(2) + ' dB each way (standard air, 7.5 g/m³ water vapour); included in the margins', aMe < 0.5 ? 'good' : aMe < 2 ? 'ok' : 'poor') : '') +
      (ec.beamE >= 0.05 || ec.beamP >= 0.05 ? chip('Narrow beam', ec.beamE.toFixed(1) + ' dB echo', 'your ' + fmtBeam(ec.myBeam)
        + ' beam' + (ec.beamP >= 0.05 ? ' and the partner’s ' + fmtBeam(ec.pBeam) : '') + ' miss part of the echo from near the Moon’s edge (the Moon is '
          + (2 * ec.moonR).toFixed(2) + '° across); ' + ec.beamP.toFixed(1) + ' dB on the path; included in the margins', ec.beamE < 1 ? 'good' : ec.beamE < 3 ? 'ok' : 'poor') : '') +
      chip('Echo spread', (2 * ec.f0E).toFixed(ec.f0E < 5 ? 1 : 0) + ' Hz', 'limb to limb (libration); half the power within '
        + (ec.w50E * 2 * ec.f0E).toFixed(ec.f0E < 5 ? 1 : 0) + ' Hz. '
          + (ec.spreadE >= 0.05 || ec.spreadP >= 0.05 ? 'Your ' + bw + ' Hz ' + (mode.wsjt ? 'tone spacing' : 'bandwidth') + ' loses '
            + ec.spreadE.toFixed(1) + ' dB of your echo, ' + ec.spreadP.toFixed(1) + ' dB on the path'
              + (ec.dxKnown ? '' : ' (partner assumed to see the same libration as you)') + '; included in the margins' : 'fits in your '
                + bw + ' Hz ' + (mode.wsjt ? 'tone spacing' : 'bandwidth')), ec.spreadE < 1 ? 'good' : ec.spreadE < 3 ? 'ok' : 'poor') +
      fadeChip +
      chip('Path loss now', L.toFixed(1) + ' dB', 'isotropic, at ' + Math.round(cur.d).toLocaleString() + ' km') +
      chip('Your system noise', Math.round(me.ts) + ' K', 'sky ' + Math.round(me.sky) + ' + Moon ' + me.moon.toFixed(1)
        + (S.freq >= 5000 ? ' (disk ' + Math.round(Link.moonTempK(S.freq, A.moonPhaseAfterFull(A.julian(cur.t)))) + ' K at this phase)' : '')
          + ' + sidelobes ' + me.side + ' + atm ' + Math.round(me.atm) + (ex.groundK >= 0.5 ? ' + ground ' + Math.round(ex.groundK) : '')
            + (ex.wxK >= 0.5 ? ' + rain/cloud ' + Math.round(ex.wxK) : '') + ', receiver ' + Math.round(me.tr)) +
      chip('To copy you need', need.toFixed(1) + ' dBW EIRP', '= ' + (needW >= 1000 ? (needW / 1000).toFixed(1) + ' kW' : Math.round(needW) + ' W') + ' into ' + pg + ' dBi') +
      '</div><div class="verdict ' + (ok ? 's3g0' : mIn >= 0 || mOut >= 0 ? 's3g1' : 's3g2') + '">'
        + (ok ? 'QSO looks possible with this partner (' + mode.name
          + ').' : mIn >= 0 ? 'One-way only: you can hear them but they would not hear you.' : mOut >= 0 ? 'One-way only: they would hear you but you could not hear them.' : 'Not possible with this partner in ' + mode.name + ' at this moment.')
            + '</div>' +
      faradayHtml(cur, chip, f2) +
      '<div class="hint">Margins are dB above the threshold (' + mode.snr.toFixed(1) + ' dB in ' + bw + ' Hz'
        + (mode.wsjt ? ', which is WSJT-X’s ' + mode.thr2500 + ' dB in 2500 Hz for a 50% chance of decoding one transmission' : '') + '). ' +
      (advMode ? 'The WSJT-X guide suggests ' + advMode.name + ' on this band' + (lk.mode === adv ? ' (selected)' : '') + '. ' : '') +
      'Included: gas absorption above 1 GHz, rain and cloud if you enter them, echo spreading and the part of the echo a narrow beam misses (Moon model from Hagfors’ radar data), polarisation for fixed linear antennas, ground reflection if you set it up, and pointing error. Not included: message averaging, Sun noise, and the partner’s own ground, weather and pointing. Treat a margin under about 3 dB as marginal. <a href="data.html#link">Data &amp; sources</a>.</div>'
        + bandTable(cur, mode);
  }
  const GROUND_OPEN_DEG = Prop.GROUND_OPEN_DEG, RAIN_H_DEFAULT = Prop.RAIN_H_DEFAULT;
  const polOf = (a, f) => (a && a.pol) || Prop.defaultPol(f);
  // Your end's extra effects at frequency f (js/prop.js): ground reflection and ground noise, rain and cloud, pointing error.
  function linkExtras(f, cur, a) {
    const pol = polOf(a, f), el = Math.max(0, cur.el), nb = Link.nearestBand(f, Link.BASE), beam = (a && a.beam) || (f === S.freq && S.beam) || Link.BASE[nb].hpbw;
    const r = { pol, beam, ground: null, groundBlocked: false, gDb: 0, groundK: 0, rainDb: 0, cloudDb: 0, wxDb: 0, wxK: 0, point: 0 };
    if (S.ground && a && a.hM > 0 && cur.el > 0) {
      if (cur.hz > GROUND_OPEN_DEG) r.groundBlocked = true;
      else {
        r.ground = Prop.groundGain({ f, el: cur.el, hM: a.hM, ground: S.ground, pol, beam, roughM: S.roughM || 0 });
        r.gDb = r.ground ? r.ground.db : 0; r.groundK = Prop.groundNoiseK({ f, el: cur.el, ground: S.ground, pol, beam });
      }
    }
    const wx = S.wx || {};
    r.rainDb = Prop.rainDb(f, wx.rain, el, pol, wx.rainH || RAIN_H_DEFAULT, (S.altM || 0) / 1000); r.cloudDb = Prop.cloudDb(f, wx.cloud, el);
    r.wxDb = r.rainDb + r.cloudDb; r.wxK = Prop.absorbNoiseK(r.wxDb);
    r.point = Prop.pointingLossDb(a && a.pointErr, beam);
    r.extraK = r.groundK + r.wxK;
    return r;
  }
  const fmtBeam = b => (b >= 2 ? Math.round(b) : b.toFixed(2)) + '\u00b0';
  // Beam and spreading losses (dB) for your own echo (E) and the path to a partner (P). Your beam is the one in My station,
  // else the band's typical station; the partner's comes from their gain (G = 26300 / beam^2, the dish relations we use: ours).
  function echoLosses(f, cur, a, pGain, bw, echoOnly) {
    const nb = Link.nearestBand(f, Link.BASE), myBeam = (a && a.beam) || (f === S.freq && S.beam) || Link.BASE[nb].hpbw;
    const pBeam = pGain > 0 ? Math.sqrt(26300 / 10 ** (pGain / 10)) : Link.BASE[nb].hpbw;
    const me = { lat: S.lat, lon: S.lon }, d = dx(), f0E = Echo.dopplerHalfHz(f, cur.t, me);
    const specE = Echo.spectrum(f, { beamA: myBeam, beamB: myBeam, dKm: cur.d });
    const r = { myBeam, pBeam, f0E, moonR: Math.asin(Echo.R_MOON / cur.d) * 180 / Math.PI, dxKnown: !!d,
      beamE: Echo.beamLossDb(f, myBeam, myBeam, cur.d), spreadE: Echo.spreadLossDb(specE, f0E, bw), w50E: Echo.acfWidths(specE).w50 };
    if (echoOnly) return r;
    const f0P = d ? Echo.dopplerHalfHz(f, cur.t, me, { lat: d.lat, lon: d.lon }) : f0E;
    r.beamP = Echo.beamLossDb(f, myBeam, pBeam, cur.d);
    r.spreadP = Echo.spreadLossDb(Echo.spectrum(f, { beamA: myBeam, beamB: pBeam, dKm: cur.d }), f0P, bw);
    return r;
  }
  function bandTable(cur, mode) {
    const rows = Object.keys(S.ants || {}).map(Number).filter(f => antOk(S.ants[f])).sort((x, y) => x - y).map(f => {
      const a = S.ants[f], el = Math.max(0, cur.el), ex = linkExtras(f, cur, a),
        ts = Link.systemTemp({ f, skyK: M.tSky(cur.l, cur.b, f, a.beam || 0), beam: a.beam || 0, dKm: cur.d, nf: a.nf || 0,
          rxLoss: a.rxLoss || 0, el, moonPhase: A.moonPhaseAfterFull(A.julian(cur.t)), extraK: ex.extraK }).ts;
      const e = echoLosses(f, cur, a, null, mode.bw, true);
      const m = Link.snrDb({ pt: a.pw, gt: a.gain, txLoss: a.txLoss, gr: a.gain, rxLoss: a.rxLoss, f, dKm: cur.d }, ts, mode.bw) - 2 * Atmos.slantDb(f, el) - e.beamE - e.spreadE
        + 2 * (ex.gDb - ex.wxDb - ex.point) - mode.snr
        - ((ex.pol === 'h' || ex.pol === 'v') && S.faraday && ion.io ? Link.polLossDb(2 * ((Faraday.rotation(ion.io, { lat: S.lat, lon: S.lon, az: cur.az, el: cur.el }, cur.t, f) || {}).deg || 0)) : 0);
      return '<tr><td>' + f + ' MHz</td><td>' + a.gain + ' dBi</td><td>' + a.pw + ' W</td><td>' + Math.round(ts) + ' K</td><td style="color:var(--'
        + (m >= 3 ? 'good' : m >= 0 ? 'ok' : 'poor') + ')">' + (m >= 0 ? '+' : '\u2212') + Math.abs(m).toFixed(1) + ' dB</td></tr>';
    });
    return rows.length > 1 ? '<table style="margin-top:8px"><tr><th>Band</th><th>Gain</th><th>Power</th><th>Sys noise</th><th>Your echo margin</th></tr>' + rows.join('') + '</table>' : '';
  }

  function renderNow() {
    renderLink();
    const s = sampleAt(scrubT), d = dx();
    $('atTime').textContent = fmtD(scrubT) + ' ' + fmtT(scrubT) + ' ' + tzLabel();
    const dop = A.dopplerHz(scrubT, S.lat, S.lon, S.freq);
    const stat = (k, v, sub) => '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + (sub || '&nbsp;') + '</div></div>';
    const illum = A.moonIllum(A.julian(scrubT));
    let html = stat('Moon elevation', s.el.toFixed(1) + '°', 'azimuth ' + s.az.toFixed(0) + '° ' + azName(s.az)) +
      stat('Obstruction there', s.hz.toFixed(0) + '°', 'needs > ' + s.ceiling.toFixed(1) + '°') +
      stat('Sky temp at Moon', Math.round(s.T) + ' K', s.ratio.toFixed(1) + '× cold sky · l=' + s.l.toFixed(0) + '° b=' + s.b.toFixed(0) + '°') +
      stat('Sun separation', s.sep.toFixed(0) + '°', 'Sun el ' + s.sunEl.toFixed(0) + '°') +
      stat('Doppler (2-way)', fmtHz(dop), S.freq + ' MHz') +
      stat('Path loss', (40 * Math.log10(s.d / 384400) >= 0 ? '+' : '') + (40 * Math.log10(s.d / 384400)).toFixed(1) + ' dB', Math.round(s.d).toLocaleString() + ' km') +
      stat('Declination', s.dec.toFixed(1) + '°', 'illuminated ' + Math.round(illum * 100) + '%');
    if (d) html += stat('Moon at ' + esc(d.name), s.dxEl.toFixed(1) + '°', 'az ' + s.dxAz.toFixed(0) + '° · min ' + S.dxMinEl + '°');
    $('nowGrid').innerHTML = html;
    const v = $('verdict');
    let cls = 's0', msg;
    if (s.state === 0) msg = 'Moon is below your true horizon';
    else if (s.state === 1) { cls = 's1'; msg = 'Moon is up but blocked — ' + s.el.toFixed(1) + '° vs ' + s.ceiling.toFixed(1) + '° needed'; }
    else if (s.state === 2) { cls = 's2'; msg = 'Clear of obstructions, but the Sun is only ' + s.sep.toFixed(0) + '° away (keep-out ' + S.sunKeep + '°)'; }
    else { cls = 's3g' + s.grade; msg = 'Usable — sky noise ' + GRADE_TXT[s.grade] + ' (' + s.ratio.toFixed(1) + '× cold sky)'
      + (s.loss > 0 ? ' · through ' + (s.ty === 2 ? 'evergreen' : 'deciduous') + ' foliage, about ' + s.loss.toFixed(1) + ' dB extra loss' : ''); }
    if (d && s.mutual) msg += ' · mutual with ' + d.name;
    else if (d && s.state === 3 && s.dxEl < S.dxMinEl) msg += ' · ' + d.name + ' cannot see it';
    v.className = 'verdict ' + cls; v.textContent = msg;
  }

  function renderStatic() {
    $('loc').value = M.latLonToLoc(S.lat, S.lon).replace(/^(..)(..)(..)$/, (m, a, b, c) => a + b + c);
    $('lat').value = +S.lat.toFixed(4); $('lon').value = +S.lon.toFixed(4);
    $('siteSel').innerHTML = '<option value="">Working profile (not saved as a site)</option>' +
      (S.sites || []).map(s => '<option value="' + s.id + '">' + esc(s.name) + ' · ' + esc(M.latLonToLoc(s.lat, s.lon)) + '</option>').join('');
    $('siteSel').value = S.activeSite || '';
    $('band').value = S.freq; $('minEl').value = S.minEl; $('margin').value = S.margin; $('sunKeep').value = S.sunKeep;
    $('beam').value = S.beam || 0; updateBeamHint(); renderAnt();
    $('altM').value = S.altM || ''; $('ground').value = S.ground || ''; $('roughM').value = S.roughM || '';
    const wx = S.wx || {}; $('wxRain').value = wx.rain || ''; $('wxCloud').value = wx.cloud || ''; $('wxRainH').value = wx.rainH || '';
    $('maxLoss').value = S.maxLoss; $('season').value = S.season; $('days').value = S.days; $('tz').value = S.tz; $('dxMinEl').value = S.dxMinEl;
    const list = $('dxList');
    list.innerHTML = S.stations.map((st, i) => '<li data-i="' + i + '" class="' + (i === S.dxSel ? 'sel' : '') + '"><span class="nm">'
      + esc(st.name) + '</span><span class="lc">' + esc(M.latLonToLoc(st.lat, st.lon)) + '</span><button class="x" data-del="' + i + '" title="Remove">✕</button></li>').join('') ||
      '<li style="cursor:default;color:var(--dim)">No stations yet</li>';
    const mc = $('mutualCard'); mc.style.display = dx() ? '' : 'none';
    $('mutualName').textContent = dx() ? dx().name : '—';
    const lg = (c, t, hatchy) => '<span><i style="background:' + (hatchy ? 'repeating-linear-gradient(135deg,#2a2220 0 3px,#5b4a45 3px 4px)' : c) + '"></i>' + t + '</span>';
    $('tlLegend').innerHTML = lg(COL.good, 'usable · good sky') + lg(COL.ok, 'usable · ok sky') + lg(COL.poor, 'usable · hot sky')
      + lg('', 'Moon up but blocked by obstructions', true) + lg('#1f6b3a', 'usable through foliage (loss shown)') + lg(COL.sunblk, 'Sun in beam')
        + (dx() ? lg(COL.dx, 'DX can see Moon') + lg('#fff', 'mutual') : '');
    $('skyLegend').innerHTML = '<span><i style="background:linear-gradient(90deg,' + heatColor(1) + ',' + heatColor(5) + ','
      + heatColor(30) + ')"></i>sky noise vs cold sky (1× → 30×)</span><span><i style="background:#ff7ad9"></i>galactic plane</span><span><i style="background:'
        + COL.sun + '"></i>Sun</span><span><i style="background:#ff9a3c"></i>your obstructions (dark = solid, green = foliage)</span>' + lg(COL.good, 'Moon track') ;
    $('locHint').textContent = 'Maidenhead: ' + M.latLonToLoc(S.lat, S.lon);
  }

  function renderAll() {
    renderStatic();
    renderNow();
    $('skyDay').textContent = '— ' + fmtD(startMs + selDay() * DAY);
    $('scrub').value = Math.round((scrubT - startMs - selDay() * DAY) / 60000);
    drawSky(); drawDetail(); drawTimeline();
    table($('passTable'), passes, false);
    table($('mutualTable'), mutuals, true);
    const hzMax = Math.max(0, ...S.horizon.el), hzAvg = S.horizon.el.reduce((a, b) => a + b, 0) / S.horizon.el.length,
      site = S.activeSite && (S.sites || []).find(x => x.id === S.activeSite);
    $('obsSummary').textContent = (site ? site.name + ': ' : '') + 'highest obstruction ' + hzMax.toFixed(0) + '°, average ' + hzAvg.toFixed(1) + '°';
  }
  function redrawFast() { renderNow(); drawSky(); drawDetail(); drawTimeline(); $('scrub').value = Math.round((scrubT - startMs - selDay() * DAY) / 60000);
    $('skyDay').textContent = '— ' + fmtD(startMs + selDay() * DAY); }

  /* ---------------- interactions ---------------- */
  function bind() {
    const num = (id, key, after) => $(id).addEventListener('change', () => { const v = parseFloat($(id).value); if (!isNaN(v)) { S[key] = v; save(); (after || recompute)(); } });
    num('minEl', 'minEl'); num('margin', 'margin'); num('sunKeep', 'sunKeep', () => { S.sunKeepUser = true; recompute(); }); num('dxMinEl', 'dxMinEl'); num('maxLoss', 'maxLoss');
    num('beam', 'beam', () => { antFor().beam = S.beam; if (!S.sunKeepUser) { S.sunKeep = Link.sunKeepDefault(S.freq, S.beam); $('sunKeep').value = S.sunKeep; } save();
      updateBeamHint(); drawSky(); recompute(); });
    bindLink();
    // dish diameter -> beamwidth, about 70 x wavelength / diameter (a rule of thumb for a typical illuminated dish)
    $('dish').addEventListener('change',
      () => { const D = parseFloat($('dish').value);
        if (D > 0) { const lam = 299.792458 / S.freq; const bw0 = 70 * lam / D; S.beam = Math.min(90, bw0 >= 2 ? Math.round(bw0) : +bw0.toFixed(2));
          $('beam').value = S.beam; const a = antFor(); a.beam = S.beam; a.dish = D; a.gain = +Link.dishGainDb(D, S.freq).toFixed(1);
          save(); renderAnt(); updateBeamHint(); drawSky(); recompute(); } });
    $('season').addEventListener('change', () => { S.season = $('season').value; save(); recompute(); });
    $('lat').addEventListener('change', () => { const v = parseFloat($('lat').value); if (Math.abs(v) <= 90) { S.lat = v; save(); recompute(); } });
    $('lon').addEventListener('change', () => { const v = parseFloat($('lon').value); if (Math.abs(v) <= 180) { S.lon = v; save(); recompute(); } });
    $('loc').addEventListener('change', () => {
      const p = M.parseLocation($('loc').value);
      if (p) { S.lat = p.lat; S.lon = p.lon; save(); $('locHint').className = 'hint'; recompute(); }
      else { $('locHint').className = 'hint err'; $('locHint').textContent = 'Not a valid locator or "lat, lon"'; }
    });
    $('band').addEventListener('change',
      () => { S.freq = +$('band').value; S.beam = (S.ants[S.freq] && S.ants[S.freq].beam) || 0; S.sunKeepUser = false;
        S.sunKeep = Link.sunKeepDefault(S.freq, S.beam); save(); updateBeamHint(); recompute(); });
    $('days').addEventListener('change', () => { S.days = +$('days').value; save(); recompute(); });
    $('tz').addEventListener('change', () => { S.tz = $('tz').value; save(); recompute(); });
    $('nowBtn').addEventListener('click', () => { scrubT = Date.now(); recompute(); });
    // --- DX station add, with optional QRZ lookup (the locator box is always editable and never overwritten once you type in it) ---
    let locFromQrz = false, qrzBusy = null;
    const looksLikeCall = v => /^[A-Za-z0-9]{1,4}\/?[A-Za-z0-9]{1,8}(\/[A-Za-z0-9]{1,4})?$/.test(v) && /\d/.test(v) && /[A-Za-z]/.test(v) && v.length >= 3;
    const dxMsg = (t, cls) => { $('dxHint').className = 'hint' + (cls ? ' ' + cls : ''); $('dxHint').textContent = t; };
    $('dxLoc').addEventListener('input', () => { locFromQrz = false; });
    async function qrzFill() {
      const call = $('dxName').value.trim().toUpperCase();
      if (locFromQrz) { $('dxLoc').value = ''; locFromQrz = false; }       // never leave another callsign's auto-filled location behind
      if (!looksLikeCall(call) || !window.Sync || !window.Sync.ready()) return null;
      if ($('dxLoc').value.trim() && !locFromQrz) return null;            // you typed a location: leave it alone
      dxMsg('Looking up ' + call + ' on QRZ…');
      let r; try { r = await window.Sync.qrz(call); } catch (e) { dxMsg('Could not reach the backend for the QRZ lookup. Enter the locator by hand.', 'err'); return null; }
      if ($('dxName').value.trim().toUpperCase() !== call) return null;   // name changed while waiting
      if ($('dxLoc').value.trim() && !locFromQrz) return null;
      if (r.status === 503) { dxMsg('QRZ lookup is not set up on the server (see README). Enter the locator by hand.'); return null; }
      if (!r.ok) { dxMsg((r.json && r.json.error) || 'QRZ lookup failed', 'err'); return null; }
      const q = r.json, pos = q.lat !== null && q.lon !== null ? { lat: q.lat, lon: q.lon } : M.parseLocation(q.grid);
      if (!pos) { dxMsg('QRZ returned no usable location. Enter it by hand.', 'err'); return null; }
      $('dxLoc').value = pos.lat.toFixed(4) + ', ' + pos.lon.toFixed(4); locFromQrz = true;
      const approx = /dxcc|state|zip/i.test(q.geoloc || '');
      dxMsg('QRZ: ' + q.call + (q.name ? ' (' + q.name + ')' : '') + ' · ' + M.latLonToLoc(pos.lat, pos.lon) + (q.geoloc ? ' · location source: ' + q.geoloc : '') +
        (approx ? ' — APPROXIMATE (not the station\'s own position), please check.' : '.') + ' Edit the locator box to override.', approx ? 'err' : '');
      return pos;
    }
    $('dxName').addEventListener('change', () => { qrzBusy = qrzFill(); });
    $('dxAdd').addEventListener('click', async () => {
      if (qrzBusy) await qrzBusy;
      if (!$('dxLoc').value.trim()) await qrzFill();
      const p = M.parseLocation($('dxLoc').value), name = $('dxName').value.trim() || ('DX' + (S.stations.length + 1));
      if (!p) { dxMsg('Enter a Maidenhead locator (e.g. JO22) or "lat, lon"' + (window.Sync && window.Sync.ready() ? ', or a callsign to look up on QRZ.' : '.'), 'err'); return; }
      dxMsg('');
      S.stations.push({ name: name.toUpperCase(), lat: p.lat, lon: p.lon, src: locFromQrz ? 'qrz' : 'manual' }); S.dxSel = S.stations.length - 1;
      $('dxName').value = ''; $('dxLoc').value = ''; locFromQrz = false; save(); recompute();
    });
    $('dxLoc').addEventListener('keydown', e => { if (e.key === 'Enter') $('dxAdd').click(); });
    $('dxName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('dxName').dispatchEvent(new Event('change')); } });
    $('dxList').addEventListener('click', e => {
      const del = e.target.closest('[data-del]');
      if (del) { const i = +del.dataset.del; S.stations.splice(i, 1); if (S.dxSel === i) S.dxSel = -1; else if (S.dxSel > i) S.dxSel--; save(); recompute(); return; }
      const li = e.target.closest('li[data-i]'); if (li) { const i = +li.dataset.i; S.dxSel = S.dxSel === i ? -1 : i; save(); recompute(); }
    });

    $('scrub').addEventListener('input', () => { scrubT = startMs + selDay() * DAY + (+$('scrub').value) * 60000; redrawFast(); });

    // timeline click
    $('timeline').addEventListener('click', e => {
      const r = $('timeline').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const day = Math.floor((y - TL.mt) / TL.rowH); if (day < 0 || day >= S.days) return;
      const f = clamp((x - TL.ml) / (r.width - TL.ml - TL.mr), 0, 0.9999);
      scrubT = startMs + day * DAY + Math.floor(f * 1440) * 60000; redrawFast();
    });
    // table row click
    const rowClick = e => { const tr = e.target.closest('tr[data-t]'); if (tr) { scrubT = +tr.dataset.t; redrawFast(); window.scrollTo({ top: 0, behavior: 'smooth' }); } };
    $('passTable').addEventListener('click', rowClick); $('mutualTable').addEventListener('click', rowClick);

    // sky chart: hover readout
    const sky = $('sky');
    sky.addEventListener('pointermove', e => {
      const r = sky.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (x >= sk.ml && x <= sk.ml + sk.pw && y >= sk.mt && y <= sk.mt + sk.ph) {
        const az = skAz(x), el = skEl(y), jd = A.julian(scrubT), eq = A.horizToEq(az, el, S.lat, A.gmstDeg(jd) + S.lon), g = A.eqToGal(eq.ra, eq.dec);
        $('skyReadout').textContent = 'az ' + az.toFixed(0) + '°  el ' + el.toFixed(0) + '°  ·  horizon ' + M.horizonAt(S.horizon, az)
          + '°  ·  sky ' + Math.round(M.tSky(g.l, g.b, S.freq, S.beam)) + ' K (' + M.skyRatio(g.l, g.b, S.freq).toFixed(1) + '×)' + featureHint(az, el, A.gmstDeg(jd) + S.lon);
      }
    });

    let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { drawSky(); drawDetail(); drawTimeline(); }, 100); });
    setInterval(() => { $('clock').textContent = new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC'; }, 1000);
    $('clock').textContent = new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  }

  /* ---------------- sites: save several locations and compare them ---------------- */
  function switchSite(id) {
    if (!id) { S.activeSite = null; save(); recompute(); return; }
    const s = S.sites.find(x => x.id === id); if (!s) return;
    S.activeSite = id; S.lat = s.lat; S.lon = s.lon; S.horizon = cloneHz(s.horizon);
    save(); recompute();
  }
  function siteStats(site, days, dxStation) {
    const step = 4, me = meFor(site.lat, site.lon, site.horizon);
    const A_ = M.analyze({ start: startMs, days, stepMin: step, me, dx: dxStation ? { lat: dxStation.lat, lon: dxStation.lon, minEl: S.dxMinEl } : null, freq: S.freq, sunKeep: S.sunKeep });
    const h = step / 60; let up = 0, usable = 0, good = 0, mutual = 0, foliage = 0;
    for (const s of A_) { if (s.el >= 0) up += h; if (s.state === 3) { usable += h; if (s.grade === 0) good += h; if (s.loss > 0) foliage += h; } if (s.mutual) mutual += h; }
    const W = M.windows(A_, step, s => s.state === 3, S.freq, me);
    return { up, usable, good, mutual, foliage, n: W.length, longest: W.reduce((m, w) => Math.max(m, w.dur / 3600000), 0) };
  }
  function bindSites() {
    const dlg = $('siteDlg'), tbl = $('cmpTable'), hint = $('cmpHint');
    $('siteSel').addEventListener('change', () => switchSite($('siteSel').value));
    $('siteSave').addEventListener('click', () => {
      const name = (prompt('Name for this site (e.g. Back garden, Front drive, Allotment):', S.activeSite ? '' : 'Back garden') || '').trim();
      if (!name) return;
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      S.sites.push({ id, name: name.slice(0, 60), lat: S.lat, lon: S.lon, horizon: cloneHz(S.horizon) });
      S.activeSite = id; save(); recompute();
    });
    function rows() {
      const list = S.sites.map(s => ({ id: s.id, name: s.name, site: s, saved: true }));
      if (!S.activeSite) list.unshift({ id: '', name: 'Working profile (unsaved)', site: { lat: S.lat, lon: S.lon, horizon: S.horizon }, saved: false });
      return list;
    }
    function compute() {
      const days = +$('cmpDays').value, d = dx(), list = rows();
      if (!list.length) { tbl.innerHTML = '<tbody><tr><td class="empty" style="cursor:default">No sites yet. Set a location and obstruction profile, then use "Save current as site…".</td></tr></tbody>';
        hint.textContent = ''; return; }
      hint.textContent = 'Computing…';
      setTimeout(() => {
        const out = list.map(r => Object.assign(r, siteStats(r.site, days, d)));
        const key = d ? 'mutual' : 'usable';
        out.sort((a, b) => b[key] - a[key]);
        const max = Math.max(1e-9, ...out.map(r => r[key]));
        hint.textContent = out.length < 2 ? 'Save more sites (move the phone scan to another spot and choose "New site") to compare them.' : 'Ranked by '
          + (d ? 'hours both you and ' + d.name + ' can use the Moon' : 'usable Moon hours') + ' over ' + days + ' days.';
        tbl.innerHTML = '<thead><tr><th>#</th><th>Site</th><th>Locator</th><th>' + (d ? 'Mutual with ' + esc(d.name) : 'Usable')
          + '</th><th></th><th>Usable</th><th>Good sky</th><th>Through foliage</th><th>Of Moon-up time</th><th>Windows</th><th>Longest</th><th></th></tr></thead><tbody>' +
          out.map((r, i) => '<tr style="cursor:default"' + (r.id === S.activeSite ? ' class="activesite"' : '') + '><td>'
            + (i === 0 && out.length > 1 ? '🏆' : i + 1) + '</td><td>' + esc(r.name) + '</td><td>' + esc(M.latLonToLoc(r.site.lat, r.site.lon)) + '</td>' +
            '<td><b>' + r[key].toFixed(0) + ' h</b></td><td style="min-width:110px"><div class="cmpbar"><i style="width:' + Math.round(100 * r[key] / max) + '%"></i></div></td>' +
            '<td>' + r.usable.toFixed(0) + ' h</td><td>' + r.good.toFixed(0) + ' h</td><td>' + (r.foliage > 0 ? r.foliage.toFixed(0) + ' h' : '–')
              + '</td><td>' + (r.up ? Math.round(100 * r.usable / r.up) : 0) + '%</td><td>' + r.n + '</td><td>' + r.longest.toFixed(1) + ' h</td>' +
            '<td>' + (r.saved ? '<button data-use="' + r.id + '">Use</button> <button data-del="' + r.id + '">Delete</button>' : '') + '</td></tr>').join('') + '</tbody>';
      }, 30);
    }
    $('siteCmp').addEventListener('click', () => { dlg.showModal(); compute(); });
    $('siteClose').addEventListener('click', () => dlg.close());
    $('cmpDays').addEventListener('change', compute);
    tbl.addEventListener('click', e => {
      const u = e.target.closest('[data-use]'), d = e.target.closest('[data-del]');
      if (u) { switchSite(u.dataset.use); dlg.close(); }
      else if (d) {
        const s = S.sites.find(x => x.id === d.dataset.del);
        if (s && confirm('Delete the site "' + s.name + '"? Its scans stay saved under Saved profiles.')) { S.sites = S.sites.filter(x => x.id !== s.id);
          if (S.activeSite === s.id) S.activeSite = null; save(); recompute(); compute(); }
      }
    });
  }

  bind();
  bindSites();
  $('skyLabels').checked = localStorage.getItem(SKYLAB_KEY) !== '0';
  $('skyLabels').addEventListener('change', () => { localStorage.setItem(SKYLAB_KEY, $('skyLabels').checked ? '1' : '0'); drawSky(); });
  $('skyPhoto').checked = localStorage.getItem(SKYPH_KEY) !== '0';   // on by default; your choice to hide it is remembered
  $('skyPhoto').addEventListener('change', () => { localStorage.setItem(SKYPH_KEY, $('skyPhoto').checked ? '1' : '0'); drawSky(); });
  recompute();
  if (window.Sync) { window.Sync.mountButton($('syncBtn')); window.Sync.start().then(r => { if (r && r.changed) location.reload(); else { skyBdId = null; drawSky(); } }); }
  // keep the day rollover honest if the page is left open
  setInterval(() => { if (dayStartFor(Date.now()) !== startMs) recompute(); }, 60000);
  window.__eme = { get state() { return S; }, get samples() { return samples; }, get passes() { return passes; } };
})();
