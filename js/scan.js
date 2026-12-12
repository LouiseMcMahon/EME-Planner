/* Live scan page: camera + motion sensors -> skyline profile. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = window.Astro, O = window.Orient, Sc = window.Scanner, T = window.Tagger, PanoM = window.Pano;
  const ENV = window.EME_ENV || { key: k => k };
  const KEY = ENV.key('eme-planner-v1');
  const D2R = Math.PI / 180;
  const norm = O.norm360;

  let planner = {};
  try { planner = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { planner = {}; }
  const bin = (planner.horizon && planner.horizon.bin) || 5;
  const scanner = new Sc.SkylineScanner(bin);
  const pano = new PanoM.Pano(4, -10, 70);                // low-resolution reference picture, built from the same frames
  const clf = new T.TagModel(planner.tagModel);          // obstruction-type suggester: learns from your tags, kept with your planner data

  const st = { running: false, paused: false, ori: null, wch: null, absolute: false, autoOffset: null, manualOffset: null,
    prev: null, speed: 0, frames: 0, accepted: 0, last: null, gpsSet: false, tag: null, taught: 0 };
  const video = $('vid'), ov = $('ov'), strip = $('strip');
  const off = document.createElement('canvas'), octx = off.getContext('2d', { willReadFrequently: true });

  const msg = (t, err) => { const m = $('msg'); m.hidden = !t; m.textContent = t || ''; m.className = err ? 'err' : ''; };
  const screenAngle = () => norm((screen.orientation && screen.orientation.angle != null) ? screen.orientation.angle : (typeof window.orientation === 'number' ? window.orientation : 0));
  const decl = () => parseFloat($('decl').value) || 0;
  const baseOffset = () => st.manualOffset !== null ? st.manualOffset : (st.absolute ? 0 : (st.autoOffset !== null ? st.autoOffset : 0));
  const totalOffset = () => baseOffset() + decl();
  const calibrated = () => st.manualOffset !== null || st.absolute || st.autoOffset !== null;

  /* ---------- sensors ---------- */
  function onOri(e) {
    if (e.alpha == null || e.beta == null) return;
    if (e.type === 'deviceorientationabsolute') st.absolute = true;
    else if (st.absolute) return;                          // prefer the absolute stream where it exists
    st.ori = { a: e.alpha, b: e.beta, g: e.gamma, t: performance.now() };
    if (typeof e.webkitCompassHeading === 'number') st.wch = e.webkitCompassHeading;
    // iOS: alpha has an arbitrary zero; webkitCompassHeading is true-ish compass. Learn the offset while upright in portrait.
    if (!st.absolute && st.wch !== null && st.manualOffset === null && screenAngle() === 0) {
      const f = O.cameraBasis(e.alpha, e.beta, e.gamma, 0).f, ae = O.azEl(f);
      if (Math.abs(ae.el) < 40) {
        const cand = norm(st.wch - ae.az);
        if (st.autoOffset === null) st.autoOffset = cand;
        else st.autoOffset = norm(st.autoOffset + 0.1 * (((cand - st.autoOffset + 540) % 360) - 180));
      }
    }
  }

  async function start() {
    if (!window.isSecureContext) { msg('Camera and motion sensors only work on HTTPS pages (or localhost). Open this page from an https:// address.', true); return; }
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') { msg('Motion & orientation permission was refused. In Safari: Settings › Apps › Safari › Motion & Orientation Access.', true); return; }
      }
      window.addEventListener('deviceorientationabsolute', onOri, true);
      window.addEventListener('deviceorientation', onOri, true);
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      video.srcObject = stream; await video.play();
      try { st.wake = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ }
    } catch (e) { msg('Could not start: ' + (e && e.message ? e.message : e), true); return; }
    msg('');
    $('setup').hidden = true; $('live').hidden = false; st.running = true;
    setInterval(tick, 100);
  }

  /* ---------- frame loop ---------- */
  function fpxFor(W, H) { return (Math.max(W, H) / 2) / Math.tan((parseFloat($('fov').value) || 69) / 2 * D2R); }

  function tick() {
    if (!st.running || video.readyState < 2 || !video.videoWidth) return;
    if (!st.ori || performance.now() - st.ori.t > 700) { $('hud').textContent = 'Waiting for motion sensor data…'; return; }
    const vw = video.videoWidth, vh = video.videoHeight, k = 360 / Math.max(vw, vh);
    // keep the whole picture (and the coverage chart below it) on screen
    const stage = $('stage'), fit = Math.min($('live').clientWidth, window.innerHeight * 0.6 * vw / vh);
    if (fit > 50) { stage.style.width = Math.round(fit) + 'px'; stage.style.margin = '0 auto'; }
    const W = Math.round(vw * k), H = Math.round(vh * k);
    if (off.width !== W || off.height !== H) { off.width = W; off.height = H; }
    octx.drawImage(video, 0, 0, W, H);
    const data = octx.getImageData(0, 0, W, H).data;
    const basis = O.cameraBasis(st.ori.a, st.ori.b, st.ori.g, screenAngle());
    const now = performance.now();
    if (st.prev) {
      const dt = (now - st.prev.t) / 1000;
      if (dt > 0) st.speed = Math.max(O.angleBetween(basis.f, st.prev.b.f), O.angleBetween(basis.r, st.prev.b.r)) / dt;
    }
    st.prev = { b: basis, t: now };
    const fpx = fpxFor(W, H), ys = scanner.analyze(data, W, H, +$('vmin').value);
    let res = null;
    const steady = st.speed <= (parseFloat($('maxSpeed').value) || 20);
    st.frames++;
    if (!st.paused && !st.fovCal && steady && calibrated()) {
      const cf = T.columnFeatures(data, W, H, ys, +$('vmin').value);
      res = scanner.addFrame({ ys, W, H, fpx, basis, offset: totalOffset(), cf, tag: st.tag }); st.accepted++;
      // add to the panorama only when the view has moved a little (keeps the phone cool)
      if (!st.lastPano || O.angleBetween(basis.f, st.lastPano.f) > 2.5 || O.angleBetween(basis.r, st.lastPano.r) > 2.5) {
        pano.addFrame({ data, W, H, fpx, basis, offset: totalOffset() }); st.lastPano = basis; st.panoDirty = true;
      }
      if (st.tag !== null) { for (const t of res.touched) clf.learn(t.f, st.tag, 0.05); st.taught += res.touched.length; }   // you said what this is: teach the suggester
    }
    st.last = { basis, W, H, fpx, ys, res, steady };
    if (st.fovCal) {
      const fc = st.fovCal;
      if (steady && st.speed > 0.5) fc.cal.feed({ data, W, H, basis });
      const e = fc.cal.estimate(Math.max(W, H));
      fc.text = 'Measuring FOV: pan slowly left and right across a textured scene (obstructions, buildings). ' +
        (e ? e.n + ' samples, ' + e.spanDeg.toFixed(0) + '° panned, now ' + e.fovDeg.toFixed(1) + '° ±' + e.spreadDeg.toFixed(1) : 'collecting…');
      if (e && e.n >= 12 && e.spanDeg >= 60 && e.spreadDeg < 2.5) finishFov(e);
    }
    draw();
  }

  /* ---------- drawing ---------- */
  // The camera overlay: skyline, sensor horizon and crosshair.
  function drawOverlay(L) {
    const cw = video.clientWidth, chh = video.clientHeight;
    if (ov.width !== cw || ov.height !== chh) { ov.width = cw; ov.height = chh; }
    const c = ov.getContext('2d'), sc = cw / L.W;
    c.clearRect(0, 0, cw, chh);
    // skyline
    c.strokeStyle = '#ff9a3c'; c.lineWidth = 2; c.beginPath();
    for (let x = 0; x < L.W; x++) { const y = L.ys[x] * sc; if (x === 0) c.moveTo(0, y); else c.lineTo(x * sc, y); }
    c.stroke();
    // sensor horizon: points with world-z = 0  =>  Y = -(f_z + X r_z)/u_z
    const b = L.basis;
    if (Math.abs(b.u[2]) > 0.05) {
      c.strokeStyle = '#33d6ff'; c.setLineDash([8, 5]); c.lineWidth = 2; c.beginPath();
      for (const x of [0, L.W]) { const X = (x - L.W / 2) / L.fpx, Y = -(b.f[2] + X * b.r[2]) / b.u[2], y = (L.H / 2 - L.fpx * Y) * sc; if (x === 0) c.moveTo(0, y); else c.lineTo(cw, y); }
      c.stroke(); c.setLineDash([]);
    }
    // crosshair
    c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath();
    c.moveTo(cw / 2 - 14, chh / 2); c.lineTo(cw / 2 + 14, chh / 2); c.moveTo(cw / 2, chh / 2 - 14); c.lineTo(cw / 2, chh / 2 + 14); c.stroke();
  }
  // Heading, pitch and roll readout, tagging hint; returns the heading.
  function updateHud(L) {
    const b = L.basis;
    const ae = O.azEl(b.f), hdg = norm(ae.az + totalOffset()), roll = Math.asin(Math.max(-1, Math.min(1, b.r[2]))) / D2R;
    $('hud').innerHTML = 'Heading ' + hdg.toFixed(0) + '°  Pitch ' + ae.el.toFixed(0) + '°  Roll ' + roll.toFixed(0) + '°<br>' +
      (calibrated() ? (st.manualOffset !== null ? 'compass: calibrated ✓' : st.absolute ? 'compass: absolute' : 'compass: auto (check it!)') : 'compass: NOT calibrated')
        + '  ·  ' + st.speed.toFixed(0) + '°/s';
    const bi = Math.floor(hdg / bin) % scanner.n, tf = scanner.typeFor(bi, clf);
    $('hud').innerHTML += '<br>'
      + (tf ? (tf.source === 'tag' ? 'tagged: ' + T.NAMES[tf.ty] : 'looks like: ' + T.NAMES[tf.best] + ' ' + Math.round(tf.conf * 100)
        + '%' + (tf.ty !== tf.best ? ' (too unsure, will save as solid)' : '')) : 'type: not enough data yet');
    let hint = '';
    if (!calibrated()) hint = 'Hold the phone upright (portrait) so the compass can settle, or calibrate on Sun/Moon/landmark';
    else if (st.fovCal) hint = st.fovCal.text;
    else if (st.paused) hint = 'Paused';
    else if (!L.steady) hint = 'Slow down — turn more gently';
    else if (L.res && L.res.needUp > 0.1) hint = '⬆ Tilt up — the top of the obstruction is above the picture';
    else if (L.res && L.res.needDown > 0.1) hint = '⬇ Tilt down — keep the top of the obstructions in the picture';
    $('hint').textContent = hint;
    return hdg;
  }
  // The coverage strip under the camera view.
  function drawStrip(L, hdg) {
    // coverage strip
    const sw = strip.clientWidth, sh = strip.clientHeight, dpr = window.devicePixelRatio || 1;
    if (strip.width !== Math.round(sw * dpr)) { strip.width = Math.round(sw * dpr); strip.height = Math.round(sh * dpr); }
    const s = strip.getContext('2d'); s.setTransform(dpr, 0, 0, dpr, 0, 0); s.clearRect(0, 0, sw, sh);
    const colour = { ok: '#3ddc84', few: '#f0b232', up: '#ef5b5b', none: '#2b3440' }, maxEl = 60, top = 4, bot = sh - 16;
    const X = az => az / 360 * sw, Y = el => bot - (bot - top) * Math.min(el, maxEl) / maxEl;
    for (let i = 0; i < scanner.n; i++) {
      const v = scanner.value(i), x0 = X(i * bin), w = sw * bin / 360;
      s.fillStyle = colour[v.status]; s.fillRect(x0, Y(v.el === null ? 0 : v.el), w - 0.5, v.el === null ? 3 : bot - Y(v.el));
    }
    const TYC = ['#9aa4b2', '#8bd450', '#1f9d55'];
    let nTag = 0; const nAuto = [0, 0, 0];
    for (let i = 0; i < scanner.n; i++) {
      const t = scanner.typeFor(i, clf); if (!t) continue;
      if (t.source === 'tag') nTag++; else nAuto[t.ty]++;
      s.globalAlpha = t.source === 'tag' ? 1 : 0.55; s.fillStyle = TYC[t.ty]; s.fillRect(X(i * bin), 0, sw * bin / 360 - 0.5, 4); s.globalAlpha = 1;
    }
    $('tagInfo').textContent = 'Tagged by you: ' + nTag + ' directions · suggested: ' + nAuto[2] + ' evergreen, ' + nAuto[1]
      + ' deciduous, ' + nAuto[0] + ' solid · the suggester has learned from ' + st.taught + ' tag samples this session (' + clf.n + ' in total).';
    const hfov = 2 * Math.atan((L.W / 2) / L.fpx) / D2R;
    s.fillStyle = '#ffffff22'; s.fillRect(X(norm(hdg - hfov / 2)), 0, sw * hfov / 360, bot);
    if (norm(hdg - hfov / 2) + hfov > 360) s.fillRect(0, 0, X(norm(hdg - hfov / 2) + hfov - 360), bot);
    s.strokeStyle = '#fff'; s.beginPath(); s.moveTo(X(hdg), 0); s.lineTo(X(hdg), bot); s.stroke();
    s.fillStyle = '#8b97a6'; s.font = '11px system-ui'; s.textAlign = 'center';
    for (const [a, t] of [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']]) s.fillText(t, Math.min(sw - 6, Math.max(6, X(a))), sh - 3);
    const cv = scanner.coverage();
    $('cover').textContent = 'Seen ' + Math.round(cv.any * 100) + '% of the circle · solid ' + Math.round(cv.ok * 100)
      + '% · needs tilting up in ' + cv.up + ' bins · ' + st.accepted + '/' + st.frames + ' frames used';
  }
  function updateDiag() {
    $('diag').textContent = JSON.stringify({ alpha: +st.ori.a.toFixed(1), beta: +st.ori.b.toFixed(1), gamma: +st.ori.g.toFixed(1), webkitCompassHeading: st.wch, absolute: st.absolute,
      autoOffset: st.autoOffset && +st.autoOffset.toFixed(1), manualOffset: st.manualOffset && +st.manualOffset.toFixed(1), decl: decl(),
        screenAngle: screenAngle(), video: video.videoWidth + 'x' + video.videoHeight, fov: $('fov').value }, null, 1);
  }
  function draw() {
    const L = st.last; if (!L) return;
    drawOverlay(L); const hdg = updateHud(L); drawStrip(L, hdg); updateDiag();
  }

  /* ---------- field-of-view calibration ---------- */
  const FOV_KEY = ENV.key('eme-scan-fov');
  try { const v = parseFloat(localStorage.getItem(FOV_KEY)); if (v > 30 && v < 120) $('fov').value = v; } catch (e) { /* ignore */ }
  $('fov').addEventListener('change', () => { try { localStorage.setItem(FOV_KEY, $('fov').value); } catch (e) { /* ignore */ } });
  function finishFov(e) {
    st.fovCal = null; $('fovBtn').textContent = '📐 Measure FOV';
    if (e.fovDeg < 35 || e.fovDeg > 115) { msg('Measured ' + e.fovDeg.toFixed(1)
      + '°, which is implausible for a phone camera. Try again on a scene with more texture, panning slowly.', true); return; }
    $('fov').value = e.fovDeg.toFixed(1); try { localStorage.setItem(FOV_KEY, $('fov').value); } catch (x) { /* ignore */ }
    msg('Camera field of view measured: ' + e.fovDeg.toFixed(1) + '° (±' + e.spreadDeg.toFixed(1) + ', ' + e.n + ' samples over '
      + e.spanDeg.toFixed(0) + '°). Applied and remembered on this phone. Re-measure if you change lens or zoom.');
  }
  $('fovBtn').addEventListener('click', () => {
    if (st.fovCal) { const e = st.fovCal.cal.estimate(360); st.fovCal = null; $('fovBtn').textContent = '📐 Measure FOV';
      msg(e ? 'Stopped. Latest estimate was ' + e.fovDeg.toFixed(1) + '° (not applied).' : 'Stopped.'); return; }
    st.fovCal = { cal: new window.FovCal.FovCalibrator(), text: '' }; $('fovBtn').textContent = '⏹ Stop measuring'; msg('');
  });

  /* ---------- calibration ---------- */
  function currentPointing() {
    if (!st.last) return null;
    const ae = O.azEl(st.last.basis.f);
    return { az: norm(ae.az + totalOffset()), el: ae.el, azRaw: ae.az };
  }
  function calibrateTo(trueAz, label, trueEl) {
    const p = currentPointing(); if (!p) return;
    st.manualOffset = norm(baseOffset() + (trueAz - p.az));
    msg('Compass set so the crosshair reads ' + trueAz.toFixed(0) + '° (' + label + ')'
      + (trueEl != null ? '. Sensor elevation read ' + p.el.toFixed(1) + '° vs true ' + trueEl.toFixed(1) + '°.' : '.'));
  }
  function body(name) {
    const lat = planner.lat != null ? planner.lat : null, lon = planner.lon;
    if (lat === null) { msg('Set your location first: tap "Use GPS", or save a location in the planner.', true); return null; }
    const t = Date.now(), jd = A.julian(t), gm = A.gmstDeg(jd), v = name === 'sun' ? A.sunVec(jd) : A.moonVec(jd);
    const r = A.topo(v, gm, lat, lon);
    if (r.el < 0) { msg('The ' + name + ' is below the horizon at your location right now.', true); return null; }
    return r;
  }

  /* ---------- panorama picture ---------- */
  function panoBlob() {
    const c = document.createElement('canvas'); c.width = pano.W; c.height = pano.H;
    const x = c.getContext('2d'); x.fillStyle = '#0b0e13'; x.fillRect(0, 0, c.width, c.height);     // unseen parts stay dark
    const img = x.createImageData(pano.W, pano.H); img.data.set(pano.rgba); const t = document.createElement('canvas'); t.width = pano.W; t.height = pano.H;
    t.getContext('2d').putImageData(img, 0, 0); x.drawImage(t, 0, 0);
    return new Promise(res => c.toBlob(res, 'image/jpeg', 0.7));
  }
  // Uploads the current panorama once per change; returns {id, elMin, elMax} or null
  async function uploadPano(S_) {
    if (!$('savePhoto').checked || pano.frames < 3 || !S_ || !S_.ready()) return null;
    if (st.photoRef && !st.panoDirty) return st.photoRef;
    const blob = await panoBlob(); if (!blob) return null;
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const r = await S_.photos.put(id, blob).catch(() => ({ ok: false }));
    if (!r.ok) return null;
    st.panoDirty = false; st.photoRef = { id, elMin: pano.elMin, elMax: pano.elMax, kb: Math.round(blob.size / 1024) };
    return st.photoRef;
  }
  function drawPanoPreview() {
    const c = $('panoPrev'); if (!c || !st.running) return; c.hidden = pano.frames < 2;
    if (c.hidden || !st.panoDirty) return;
    c.width = pano.W; c.height = pano.H; const x = c.getContext('2d'), img = x.createImageData(pano.W, pano.H); img.data.set(pano.rgba); x.putImageData(img, 0, 0);
    $('panoInfo').textContent = 'Panorama: ' + Math.round(pano.coverage(0, 40) * 100) + '% of the 0–40° band pictured so far.';
  }
  setInterval(drawPanoPreview, 1500);

  /* ---------- storage ---------- */
  const readState = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
  // newSite = {id,name,lat,lon} to start a fresh site from this scan alone; otherwise update the active site / working profile
  function mergedPlanner(newSite, photo) {
    const cur = readState(), auto = $('applySug').checked;
    if (newSite) {
      const hz = { bin, el: scanner.toHorizon(null), ty: scanner.toTypes(clf, auto, null), tq: scanner.toConf(clf, auto, null) };
      if (photo) hz.photo = photo;
      cur.sites = (cur.sites || []).concat([{ id: newSite.id, name: newSite.name, lat: newSite.lat, lon: newSite.lon, horizon: hz }]);
      cur.activeSite = newSite.id; cur.lat = newSite.lat; cur.lon = newSite.lon; cur.horizon = { bin, el: hz.el.slice(), ty: hz.ty.slice(), tq: hz.tq.slice() };
      if (hz.photo) cur.horizon.photo = Object.assign({}, hz.photo); cur.tagModel = clf.toJSON();
      return cur;
    }
    const existing = cur.horizon && cur.horizon.bin === bin ? cur.horizon.el : null;
    const existingTy = cur.horizon && cur.horizon.bin === bin && Array.isArray(cur.horizon.ty) ? cur.horizon.ty : null;
    const existingTq = cur.horizon && cur.horizon.bin === bin && Array.isArray(cur.horizon.tq) ? cur.horizon.tq : null;
    const keepPhoto = photo || (cur.horizon && cur.horizon.photo) || null;   // a scan without a new picture keeps the old one
    cur.horizon = { bin, el: scanner.toHorizon(existing), ty: scanner.toTypes(clf, auto, existingTy), tq: scanner.toConf(clf, auto, existingTq) };
    if (keepPhoto) cur.horizon.photo = keepPhoto; cur.tagModel = clf.toJSON();
    if (st.gpsSet) { cur.lat = planner.lat; cur.lon = planner.lon; }
    const site = cur.activeSite && (cur.sites || []).find(s => s.id === cur.activeSite);
    if (site) { site.horizon = { bin, el: cur.horizon.el.slice(), ty: cur.horizon.ty.slice(), tq: cur.horizon.tq.slice() };
      if (cur.horizon.photo) site.horizon.photo = Object.assign({}, cur.horizon.photo); if (cur.lat != null) { site.lat = cur.lat; site.lon = cur.lon; } }
    return cur;
  }
  function fillTargets() {
    const cur = readState(), site = cur.activeSite && (cur.sites || []).find(s => s.id === cur.activeSite);
    $('target').innerHTML = '<option value="current">'
      + (site ? 'Update site: ' + site.name.replace(/[<>&"]/g, '') : 'Update my working profile') + '</option><option value="new">➕ A new site (a different place)…</option>';
  }
  function getLocation() {
    return new Promise(resolve => {
      if (st.gpsSet) return resolve({ lat: planner.lat, lon: planner.lon });
      const fallback = () => {
        const cur = readState();
        if (cur.lat != null && confirm('Could not get a GPS fix. Use the planner\'s saved location (' + cur.lat.toFixed(4) + ', '
          + cur.lon.toFixed(4) + ') for this new site?')) resolve({ lat: cur.lat, lon: cur.lon }); else resolve(null);
      };
      if (!navigator.geolocation) return fallback();
      navigator.geolocation.getCurrentPosition(p => { planner.lat = p.coords.latitude; planner.lon = p.coords.longitude; st.gpsSet = true;
        resolve({ lat: planner.lat, lon: planner.lon }); }, fallback, { enableHighAccuracy: true, timeout: 12000 });
    });
  }

  function wire() {
    $('startBtn').addEventListener('click', start);
    $('pauseBtn').addEventListener('click', () => { st.paused = !st.paused; $('pauseBtn').textContent = st.paused ? '▶ Resume' : '⏸ Pause'; });
    $('tagBtns').addEventListener('click', e => {
      const b = e.target.closest('button[data-tag]'); if (!b) return;
      st.tag = b.dataset.tag === 'auto' ? null : +b.dataset.tag;
      [...$('tagBtns').children].forEach(x => x.classList.toggle('on', x === b));
    });
    $('resetBtn').addEventListener('click', () => { if (confirm('Throw away everything scanned so far?')) { scanner.reset(); st.accepted = 0; st.frames = 0; } });
    $('markBtn').addEventListener('click',
      () => { const p = currentPointing(); if (!p) return; scanner.markExact(p.az, p.el, 10);
        msg('Marked: obstruction at ' + p.az.toFixed(0) + '° is ' + p.el.toFixed(1) + '° high (±5°).'); });
    $('calSun').addEventListener('click', () => { const r = body('sun'); if (r) calibrateTo(r.az, 'Sun', r.el); });
    $('calMoon').addEventListener('click', () => { const r = body('moon'); if (r) calibrateTo(r.az, 'Moon', r.el); });
    $('calLm').addEventListener('click',
      () => { const v = parseFloat(prompt('True compass bearing (°) of the thing the crosshair is on:')); if (!isNaN(v)) calibrateTo(norm(v), 'landmark'); });
    $('gpsBtn').addEventListener('click', () => {
      if (!navigator.geolocation) { msg('Geolocation not available.', true); return; }
      navigator.geolocation.getCurrentPosition(p => { planner.lat = p.coords.latitude; planner.lon = p.coords.longitude; st.gpsSet = true;
        msg('Location set: ' + planner.lat.toFixed(4) + ', ' + planner.lon.toFixed(4) + ' (saved with the scan).'); },
        e => msg('Could not get location: ' + e.message, true), { enableHighAccuracy: true, timeout: 15000 });
    });
    // Large, unmissable result card (the strip of text at the top of the page is easy to miss while you are down at the button)
    const esc = t => String(t).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
    function showResult(kind, title, lines) {
      const d = $('saveDlg'); d.className = kind; $('saveTitle').textContent = title;
      $('saveBody').innerHTML = '<ul>' + lines.map(l => '<li>' + l + '</li>').join('') + '</ul>';
      if (!d.open) d.showModal();
      if (navigator.vibrate) navigator.vibrate(kind === 'bad' ? [80, 60, 80] : 60);
    }
    $('saveClose').addEventListener('click', () => $('saveDlg').close());
    $('saveBtn').addEventListener('click', async () => {
      const btn = $('saveBtn'), label0 = btn.textContent;
      btn.disabled = true; btn.textContent = '⏳ Saving…';
      let ok = false;
      try { ok = await doSave(); } finally { btn.disabled = false; btn.textContent = label0; }
      if (ok) btn_ok();
    });
    async function doSave() {
      let m, newSite = null;
      if ($('target').value === 'new') {
        const name = (prompt('Name for this new site (e.g. Front drive, Allotment, Hilltop):') || '').trim();
        if (!name) return;
        msg('Getting your location for the new site…');
        const loc = await getLocation(); if (!loc) { showResult('bad', '✗ Not saved', ['A new site needs a location, and none could be read. Tap “Use GPS” and try again.']); return; }
        newSite = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: name.slice(0, 60), lat: loc.lat, lon: loc.lon };
      }
      const S0 = window.Sync, photo = await uploadPano(S0);
      if ($('savePhoto').checked && pano.frames >= 3 && !photo && S0 && S0.ready()) msg('The panorama picture could not be uploaded; saving the scan without it.', true);
      try { m = mergedPlanner(newSite, photo); localStorage.setItem(KEY, JSON.stringify(m)); }
      catch (e) { showResult('bad', '✗ Not saved', ['Could not write to this phone: ' + esc(e.message)]); return; }
      fillTargets();
      const S_ = window.Sync;
      if (S_ && S_.ready()) {
        const label = 'Live scan ' + new Date().toLocaleString() + (newSite ? ' — ' + newSite.name : ''), cv = scanner.coverage();
        S_.noteChange();                                   // queue the planner-state push
        const [, rec] = await Promise.all([S_.pushNow(),
          S_.scans.create({ label, source: 'scan', bin, el: m.horizon.el, ty: m.horizon.ty, tq: m.horizon.tq, photo: m.horizon.photo || null,
            lat: m.lat, lon: m.lon, meta: { coverage: +cv.any.toFixed(2), solid: +cv.ok.toFixed(2), fov: +$('fov').value } }).catch(() => ({ ok: false }))]);
        msg('');
        const site = m.activeSite && (m.sites || []).find(s => s.id === m.activeSite), where = site ? '<b>' + esc(site.name) + '</b>' : 'your working profile';
        const hz = m.horizon, deg = k => Math.round(hz.el.reduce((n, e, i) => n + (e > 0 && ((hz.ty && hz.ty[i]) || 0) === k ? 1 : 0), 0) * hz.bin);
        const lines = ['Updated ' + where + (newSite ? ' (new site)' : '') + ' with this scan.',
          'Obstructions: ' + deg(0) + '° solid, ' + deg(1) + '° deciduous, ' + deg(2) + '° evergreen; highest ' + Math.max(0, ...hz.el).toFixed(0) + '°.'];
        const sug = hz.tq ? hz.tq.filter((q, i) => q >= 0 && q <= 100 && hz.el[i] > 0).length : 0;
        if (sug) lines.push(Math.round(sug * hz.bin) + '° were typed by the suggester; review them on the obstructions page.');
        lines.push(photo ? 'Panorama picture uploaded (' + photo.kb
          + ' KB).' : ($('savePhoto').checked && pano.frames >= 3 ? '<b>Panorama picture was NOT uploaded</b>; the profile was saved without it.' : 'No panorama picture saved.'));
        const synced = rec.ok && S_.status === 'synced';
        lines.push(synced ? 'Synced to your server and kept in saved profiles. The planner on your PC now has it.' : '<b>Not reached the server.</b> Saved on this phone only; it will sync when you are back online.');
        showResult(synced && (photo || !$('savePhoto').checked || pano.frames < 3) ? 'good' : 'warn', synced ? '✓ Saved' : '⚠ Saved on this phone only', lines);
        return synced;
      } else showResult('warn', '⚠ Saved on this phone only', ['No backend connected, so this is not backed up. Use Download to keep a copy.']);
    }
    function btn_ok() { const b = $('saveBtn'); b.textContent = '✓ Saved'; setTimeout(() => { if (!b.disabled) b.textContent = '💾 Save to planner'; }, 3000); }
    $('dlBtn').addEventListener('click', () => {
      const m = mergedPlanner(), blob = new Blob([JSON.stringify({ lat: m.lat, lon: m.lon, bin: m.horizon.bin, el: m.horizon.el, ty: m.horizon.ty }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'eme-horizon-scan.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    if (!window.isSecureContext) msg('This page is not on HTTPS, so the camera and motion sensors will be blocked. Open it from an https:// address.', true);
  }
  wire();
  fillTargets();
  if (window.Sync) { window.Sync.mountButton($('syncBtn')); window.Sync.start().then(r => { if (r && r.changed) location.reload(); }); }
  window.__scan = { scanner, st, clf, pano };
})();
