/* Live scan page: camera + motion sensors -> skyline profile. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = window.Astro, O = window.Orient, Sc = window.Scanner, T = window.Tagger, PanoM = window.Pano, SV = window.ScanView, SL = window.ScanLogic, QL = window.QrLogin;
  const ENV = window.EME_ENV || { key: k => k }, KEY = ENV.key('eme-planner-v1');
  const norm = O.norm360;

  const readState = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
  const planner = readState();
  const bin = (planner.horizon && planner.horizon.bin) || 5;
  const scanner = new Sc.SkylineScanner(bin);
  const pano = new PanoM.Pano(4, -10, 70);                // low-resolution reference picture, built from the same frames
  const clf = new T.TagModel(planner.tagModel);          // obstruction-type suggester: learns from your tags, kept with your planner data
  const ai = window.SegRun.mount({ box: $('useAi'), info: $('aiInfo'), key: ENV.key('eme-scan-ai'), scanner });     // camera AI: types from a small neural network

  const st = { running: false, paused: false, ori: null, wch: null, absolute: false, autoOffset: null, manualOffset: null,
    prev: null, speed: 0, frames: 0, accepted: 0, last: null, gpsSet: false, tag: null, taught: 0 };
  const video = $('vid'), ov = $('ov'), strip = $('strip');
  const off = document.createElement('canvas'), octx = off.getContext('2d', { willReadFrequently: true });

  const msg = (t, err) => { const m = $('msg'); m.hidden = !t; m.textContent = t || ''; m.className = err ? 'err' : ''; };
  const screenAngle = () => norm((screen.orientation && screen.orientation.angle != null) ? screen.orientation.angle : (typeof window.orientation === 'number' ? window.orientation : 0));
  const decl = () => parseFloat($('decl').value) || 0;
  const totalOffset = () => SL.baseOffset(st) + decl();

  /* ---------- sensors ---------- */
  const sensors = {
    onOri(e) {
      if (e.alpha == null || e.beta == null) return;
      if (e.type === 'deviceorientationabsolute') st.absolute = true;
      else if (st.absolute) return;                          // prefer the absolute stream where it exists
      st.ori = { a: e.alpha, b: e.beta, g: e.gamma, t: performance.now() };
      if (typeof e.webkitCompassHeading === 'number') st.wch = e.webkitCompassHeading;
      // iOS: learn the compass offset while upright in portrait
      if (!st.absolute && st.wch !== null && st.manualOffset === null && screenAngle() === 0) st.autoOffset = SL.learnOffset(st.autoOffset, st.wch, e);
    },
    // Asks for motion permission where the browser wants it; returns false (after saying why) when refused.
    async permission() {
      if (typeof DeviceOrientationEvent === 'undefined' || typeof DeviceOrientationEvent.requestPermission !== 'function') return true;
      if (await DeviceOrientationEvent.requestPermission() === 'granted') return true;
      msg('Motion & orientation permission was refused. In Safari: Settings › Apps › Safari › Motion & Orientation Access.', true); return false;
    },
    async start() {
      if ($('startBtn').disabled) return;                    // this device has no camera or motion sensors (see the device check below)
      if (!window.isSecureContext) { msg('Camera and motion sensors only work on HTTPS pages (or localhost). Open this page from an https:// address.', true); return; }
      try {
        if (!await sensors.permission()) return;
        window.addEventListener('deviceorientationabsolute', sensors.onOri, true);
        window.addEventListener('deviceorientation', sensors.onOri, true);
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        video.srcObject = stream; await video.play();
        try { st.wake = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ }
      } catch (e) { msg('Could not start: ' + (e && e.message ? e.message : e), true); return; }
      msg('');
      $('setup').hidden = true; $('live').hidden = false; st.running = true;
      setInterval(frame.tick, 100);
    }
  };

  /* ---------- frame loop ---------- */
  const frame = {
    fpxFor: (W, H) => SV.focalPx(W, H, $('fov').value),
    // Keep the whole picture (and the coverage chart below it) on screen.
    fit(vw, vh) {
      const fit = Math.min($('live').clientWidth, window.innerHeight * 0.6 * vw / vh);
      if (fit > 50) { $('stage').style.width = Math.round(fit) + 'px'; $('stage').style.margin = '0 auto'; }
    },
    // The current camera picture scaled to about 360 pixels on its long side: { data, W, H }.
    grab() {
      const vw = video.videoWidth, vh = video.videoHeight, k = 360 / Math.max(vw, vh);
      frame.fit(vw, vh);
      const W = Math.round(vw * k), H = Math.round(vh * k);
      if (off.width !== W || off.height !== H) { off.width = W; off.height = H; }
      octx.drawImage(video, 0, 0, W, H);
      return { data: octx.getImageData(0, 0, W, H).data, W, H };
    },
    // Frames are only used while scanning (not paused, not measuring the field of view), turning gently, with a calibrated compass.
    accepting: steady => !st.paused && !st.fovCal && steady && SL.calibrated(st),
    // Feed an accepted frame to the scanner, the panorama and (when you tagged a type) the suggester; returns the scanner's result.
    accept(f) {
      const { data, W, H, fpx, basis, ys } = f, cf = T.columnFeatures(data, W, H, ys, +$('vmin').value);
      const res = scanner.addFrame({ ys, W, H, fpx, basis, offset: totalOffset(), cf, tag: st.tag }); st.accepted++;
      if (SL.viewMoved(basis, st.lastPano)) { pano.addFrame({ data, W, H, fpx, basis, offset: totalOffset() }); st.lastPano = basis; st.panoDirty = true; }
      if (st.tag !== null) { for (const t of res.touched) clf.learn(t.f, st.tag, 0.05); st.taught += res.touched.length; }   // you said what this is: teach the suggester
      return res;
    },
    tick() {
      if (!st.running || video.readyState < 2 || !video.videoWidth) return;
      if (!st.ori || performance.now() - st.ori.t > 700) { $('hud').textContent = 'Waiting for motion sensor data…'; return; }
      const g = frame.grab(), basis = O.cameraBasis(st.ori.a, st.ori.b, st.ori.g, screenAngle()), now = performance.now();
      st.speed = SL.turnSpeed(st.prev, basis, now, st.speed); st.prev = { b: basis, t: now };
      const fpx = frame.fpxFor(g.W, g.H), ys = scanner.analyze(g.data, g.W, g.H, +$('vmin').value), steady = st.speed <= (parseFloat($('maxSpeed').value) || 20);
      st.frames++;
      const f = { data: g.data, W: g.W, H: g.H, fpx, basis, ys };
      const res = frame.accepting(steady) ? frame.accept(f) : null;
      if (res) ai.submit(f, { ys, W: g.W, H: g.H, fpx, basis, offset: totalOffset() });
      st.last = { basis, W: g.W, H: g.H, fpx, ys, res, steady };
      if (st.fovCal) fov.step(f, steady);
      view.draw();
    }
  };

  /* ---------- drawing ---------- */
  const view = {
    // The camera overlay: skyline, sensor horizon and crosshair.
    overlay(L) {
      const cw = video.clientWidth, chh = video.clientHeight;
      if (ov.width !== cw || ov.height !== chh) { ov.width = cw; ov.height = chh; }
      const c = ov.getContext('2d'), sc = cw / L.W;
      c.clearRect(0, 0, cw, chh);
      c.strokeStyle = '#ff9a3c'; c.lineWidth = 2; c.beginPath();      // skyline
      for (let x = 0; x < L.W; x++) { const y = L.ys[x] * sc; if (x === 0) c.moveTo(0, y); else c.lineTo(x * sc, y); }
      c.stroke();
      view.sensorHorizon(c, L, cw, sc);
      c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath();      // crosshair
      c.moveTo(cw / 2 - 14, chh / 2); c.lineTo(cw / 2 + 14, chh / 2); c.moveTo(cw / 2, chh / 2 - 14); c.lineTo(cw / 2, chh / 2 + 14); c.stroke();
    },
    // sensor horizon: points with world-z = 0  =>  Y = -(f_z + X r_z)/u_z
    sensorHorizon(c, L, cw, sc) {
      const b = L.basis;
      if (!(Math.abs(b.u[2]) > 0.05)) return;
      c.strokeStyle = '#33d6ff'; c.setLineDash([8, 5]); c.lineWidth = 2; c.beginPath();
      for (const x of [0, L.W]) { const X = (x - L.W / 2) / L.fpx, Y = -(b.f[2] + X * b.r[2]) / b.u[2], y = (L.H / 2 - L.fpx * Y) * sc; if (x === 0) c.moveTo(0, y); else c.lineTo(cw, y); }
      c.stroke(); c.setLineDash([]);
    },
    // Heading, pitch and roll readout, tagging hint; returns the heading.
    hud(L) {
      const b = L.basis, ae = O.azEl(b.f), hdg = norm(ae.az + totalOffset());
      $('hud').innerHTML = SV.headingText(hdg, ae.el, SV.rollDeg(b.r[2]), SV.compassText(SL.calibrated(st), st.manualOffset, st.absolute), st.speed)
        + '<br>' + SV.typeText(scanner.typeFor(Math.floor(hdg / bin) % scanner.n, clf), T.NAMES);
      $('hint').textContent = SV.hintFor({ calibrated: SL.calibrated(st), fovCal: !!st.fovCal, fovText: st.fovCal && st.fovCal.text, paused: st.paused, steady: L.steady,
        needUp: L.res ? L.res.needUp : 0, needDown: L.res ? L.res.needDown : 0 });
      return hdg;
    },
    // Heights per bin (green solid, amber few, red tilt up) on the coverage strip.
    stripHeights(s, X, Y, sw, bot) {
      const colour = { ok: '#3ddc84', few: '#f0b232', up: '#ef5b5b', none: '#2b3440' };
      for (let i = 0; i < scanner.n; i++) {
        const v = scanner.value(i), x0 = X(i * bin), w = sw * bin / 360;
        s.fillStyle = colour[v.status]; s.fillRect(x0, Y(v.el === null ? 0 : v.el), w - 0.5, v.el === null ? 3 : bot - Y(v.el));
      }
    },
    // The type of each bin as a thin bar along the top (full colour when you tagged it, faded when it is a guess); returns the types.
    stripTypes(s, X, sw) {
      const TYC = ['#9aa4b2', '#8bd450', '#1f9d55'], types = [];
      for (let i = 0; i < scanner.n; i++) {
        const t = scanner.typeFor(i, clf); types.push(t); if (!t) continue;
        s.globalAlpha = t.source === 'tag' ? 1 : 0.55; s.fillStyle = TYC[t.ty]; s.fillRect(X(i * bin), 0, sw * bin / 360 - 0.5, 4); s.globalAlpha = 1;
      }
      return types;
    },
    // The coverage strip under the camera view.
    strip(L, hdg) {
      const sw = strip.clientWidth, sh = strip.clientHeight, dpr = window.devicePixelRatio || 1;
      if (strip.width !== Math.round(sw * dpr)) { strip.width = Math.round(sw * dpr); strip.height = Math.round(sh * dpr); }
      const s = strip.getContext('2d'); s.setTransform(dpr, 0, 0, dpr, 0, 0); s.clearRect(0, 0, sw, sh);
      const maxEl = 60, top = 4, bot = sh - 16, X = az => az / 360 * sw, Y = el => bot - (bot - top) * Math.min(el, maxEl) / maxEl;
      view.stripHeights(s, X, Y, sw, bot);
      $('tagInfo').textContent = SV.tagInfoText(SV.tagCounts(view.stripTypes(s, X, sw)), st.taught, clf.n);
      s.fillStyle = '#ffffff22'; for (const sp of SV.viewSpans(hdg, L.W, L.fpx)) s.fillRect(X(sp.from), 0, sw * sp.width / 360, bot);
      s.strokeStyle = '#fff'; s.beginPath(); s.moveTo(X(hdg), 0); s.lineTo(X(hdg), bot); s.stroke();
      s.fillStyle = '#8b97a6'; s.font = '11px system-ui'; s.textAlign = 'center';
      for (const [a, t] of [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']]) s.fillText(t, Math.min(sw - 6, Math.max(6, X(a))), sh - 3);
      $('cover').textContent = SV.coverText(scanner.coverage(), st.accepted, st.frames);
    },
    diag() {
      $('diag').textContent = JSON.stringify({ alpha: +st.ori.a.toFixed(1), beta: +st.ori.b.toFixed(1), gamma: +st.ori.g.toFixed(1), webkitCompassHeading: st.wch, absolute: st.absolute,
        autoOffset: st.autoOffset && +st.autoOffset.toFixed(1), manualOffset: st.manualOffset && +st.manualOffset.toFixed(1), decl: decl(),
        screenAngle: screenAngle(), video: video.videoWidth + 'x' + video.videoHeight, fov: $('fov').value }, null, 1);
    },
    draw() {
      const L = st.last; if (!L) return;
      view.overlay(L); const hdg = view.hud(L); view.strip(L, hdg); view.diag();
    }
  };

  /* ---------- field-of-view calibration ---------- */
  const FOV_KEY = ENV.key('eme-scan-fov');
  const fov = {
    save() { try { localStorage.setItem(FOV_KEY, $('fov').value); } catch (e) { /* ignore */ } },
    restore() { try { const v = parseFloat(localStorage.getItem(FOV_KEY)); if (v > 30 && v < 120) $('fov').value = v; } catch (e) { /* ignore */ } },
    finish(e) {
      st.fovCal = null; $('fovBtn').textContent = '📐 Measure FOV';
      const r = SL.fovResult(e);
      if (r.ok) { $('fov').value = r.value; fov.save(); }
      msg(r.message, !r.ok);
    },
    // One frame of the measurement: feed it while you are panning, and finish when the estimate is good enough.
    step(f, steady) {
      const fc = st.fovCal;
      if (steady && st.speed > 0.5) fc.cal.feed({ data: f.data, W: f.W, H: f.H, basis: f.basis });
      const e = fc.cal.estimate(Math.max(f.W, f.H));
      fc.text = SL.fovText(e);
      if (SL.fovDone(e)) fov.finish(e);
    },
    toggle() {
      if (st.fovCal) { const e = st.fovCal.cal.estimate(360); st.fovCal = null; $('fovBtn').textContent = '📐 Measure FOV'; msg(SL.fovStopped(e)); return; }
      st.fovCal = { cal: new window.FovCal.FovCalibrator(), text: '' }; $('fovBtn').textContent = '⏹ Stop measuring'; msg('');
    }
  };

  /* ---------- calibration ---------- */
  const calib = {
    pointing() {
      if (!st.last) return null;
      const ae = O.azEl(st.last.basis.f);
      return { az: norm(ae.az + totalOffset()), el: ae.el, azRaw: ae.az };
    },
    to(trueAz, label, trueEl) {
      const p = calib.pointing(); if (!p) return;
      st.manualOffset = SL.manualOffsetFor(st, trueAz, p);
      msg(SL.calibrationText(trueAz, label, p, trueEl));
    },
    // Point the crosshair at the Sun or Moon and the compass is set from where it really is.
    body(name) {
      const r = SL.bodyAt(A, name, planner.lat != null ? planner.lat : null, planner.lon, Date.now());
      if (r.error) { msg(r.error, true); return; }
      calib.to(r.r.az, name === 'sun' ? 'Sun' : 'Moon', r.r.el);
    },
    mark() { const p = calib.pointing(); if (!p) return; scanner.markExact(p.az, p.el, 10); msg(SL.markText(p)); },
    landmark() { const v = parseFloat(prompt('True compass bearing (°) of the thing the crosshair is on:')); if (!isNaN(v)) calib.to(norm(v), 'landmark'); },
    gps() {
      if (!navigator.geolocation) { msg('Geolocation not available.', true); return; }
      navigator.geolocation.getCurrentPosition(p => { planner.lat = p.coords.latitude; planner.lon = p.coords.longitude; st.gpsSet = true;
        msg('Location set: ' + planner.lat.toFixed(4) + ', ' + planner.lon.toFixed(4) + ' (saved with the scan).'); },
        e => msg('Could not get location: ' + e.message, true), { enableHighAccuracy: true, timeout: 15000 });
    }
  };

  /* ---------- panorama picture ---------- */
  const panoUi = {
    blob() {
      const c = document.createElement('canvas'); c.width = pano.W; c.height = pano.H;
      const x = c.getContext('2d'); x.fillStyle = '#0b0e13'; x.fillRect(0, 0, c.width, c.height);     // unseen parts stay dark
      const img = x.createImageData(pano.W, pano.H); img.data.set(pano.rgba); const t = document.createElement('canvas'); t.width = pano.W; t.height = pano.H;
      t.getContext('2d').putImageData(img, 0, 0); x.drawImage(t, 0, 0);
      return new Promise(res => c.toBlob(res, 'image/jpeg', 0.7));
    },
    // Uploads the current panorama once per change; returns {id, elMin, elMax} or null
    async upload(S_) {
      if (!$('savePhoto').checked || pano.frames < 3 || !S_ || !S_.ready()) return null;
      if (st.photoRef && !st.panoDirty) return st.photoRef;
      const blob = await panoUi.blob(); if (!blob) return null;
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const r = await S_.photos.put(id, blob).catch(() => ({ ok: false }));
      if (!r.ok) return null;
      st.panoDirty = false; st.photoRef = { id, elMin: pano.elMin, elMax: pano.elMax, kb: Math.round(blob.size / 1024) };
      return st.photoRef;
    },
    preview() {
      const c = $('panoPrev'); if (!c || !st.running) return; c.hidden = pano.frames < 2;
      if (c.hidden || !st.panoDirty) return;
      c.width = pano.W; c.height = pano.H; const x = c.getContext('2d'), img = x.createImageData(pano.W, pano.H); img.data.set(pano.rgba); x.putImageData(img, 0, 0);
      $('panoInfo').textContent = 'Panorama: ' + Math.round(pano.coverage(0, 40) * 100) + '% of the 0–40° band pictured so far.';
    }
  };

  /* ---------- storage and saving ---------- */
  const store = {
    // newSite = {id,name,lat,lon} to start a fresh site from this scan alone; otherwise update the active site / working profile
    merged: (newSite, photo) => SV.mergeScan(readState(), { bin, scanner, clf, auto: $('applySug').checked, gps: st.gpsSet ? { lat: planner.lat, lon: planner.lon } : null }, newSite, photo),
    fillTargets() {
      const cur = readState();
      $('target').innerHTML = SL.targetLabel(cur.activeSite && (cur.sites || []).find(s => s.id === cur.activeSite));
    },
    location() {
      return new Promise(resolve => {
        if (st.gpsSet) return resolve({ lat: planner.lat, lon: planner.lon });
        const fallback = () => { const cur = readState(); resolve(cur.lat != null && confirm(SL.gpsFallbackText(cur)) ? { lat: cur.lat, lon: cur.lon } : null); };
        if (!navigator.geolocation) return fallback();
        navigator.geolocation.getCurrentPosition(p => { planner.lat = p.coords.latitude; planner.lon = p.coords.longitude; st.gpsSet = true;
          resolve({ lat: planner.lat, lon: planner.lon }); }, fallback, { enableHighAccuracy: true, timeout: 12000 });
      });
    },
    // Large, unmissable result card (the strip of text at the top of the page is easy to miss while you are down at the button)
    showResult(kind, title, lines) {
      const d = $('saveDlg'); d.className = kind; $('saveTitle').textContent = title;
      $('saveBody').innerHTML = '<ul>' + lines.map(l => '<li>' + l + '</li>').join('') + '</ul>';
      if (!d.open) d.showModal();
      if (navigator.vibrate) navigator.vibrate(kind === 'bad' ? [80, 60, 80] : 60);
    },
    // Asks for a name and location when the scan is for a new site; null = nothing to add, false = cancelled or failed (already reported).
    async askNewSite() {
      if ($('target').value !== 'new') return null;
      const name = (prompt('Name for this new site (e.g. Front drive, Allotment, Hilltop):') || '').trim();
      if (!name) return false;
      msg('Getting your location for the new site…');
      const loc = await store.location();
      if (!loc) { store.showResult('bad', '✗ Not saved', ['A new site needs a location, and none could be read. Tap “Use GPS” and try again.']); return false; }
      return { id: SL.newSiteId(Date.now(), Math.random()), name: name.slice(0, 60), lat: loc.lat, lon: loc.lon };
    },
    // Sends the saved profile to the backend and shows the outcome; returns whether it reached the server.
    async push(m, newSite, photo) {
      const S_ = window.Sync, cv = scanner.coverage(), wantPhoto = $('savePhoto').checked && pano.frames >= 3;
      const label = 'Live scan ' + new Date().toLocaleString() + (newSite ? ' — ' + newSite.name : '');
      S_.noteChange();                                   // queue the planner-state push
      const [, rec] = await Promise.all([S_.pushNow(),
        S_.scans.create({ label, source: 'scan', bin, el: m.horizon.el, ty: m.horizon.ty, tq: m.horizon.tq, photo: m.horizon.photo || null,
          lat: m.lat, lon: m.lon, meta: { coverage: +cv.any.toFixed(2), solid: +cv.ok.toFixed(2), fov: +$('fov').value } }).catch(() => ({ ok: false }))]);
      msg('');
      const synced = rec.ok && S_.status === 'synced', v = SL.saveVerdict(synced, photo || !wantPhoto);
      store.showResult(v.kind, v.title, SL.savedLines({ m, newSite, photo, wantPhoto, synced }));
      return synced;
    },
    async save() {
      const newSite = await store.askNewSite(); if (newSite === false) return false;
      const S0 = window.Sync, photo = await panoUi.upload(S0);
      if ($('savePhoto').checked && pano.frames >= 3 && !photo && S0 && S0.ready()) msg('The panorama picture could not be uploaded; saving the scan without it.', true);
      let m;
      try { m = store.merged(newSite, photo); localStorage.setItem(KEY, JSON.stringify(m)); }
      catch (e) { store.showResult('bad', '✗ Not saved', ['Could not write to this phone: ' + SL.esc(e.message)]); return false; }
      store.fillTargets();
      if (window.Sync && window.Sync.ready()) return store.push(m, newSite, photo);
      store.showResult('warn', '⚠ Saved on this phone only', ['No backend connected, so this is not backed up. Use Download to keep a copy.']);
      return false;
    },
    async onSave() {
      const btn = $('saveBtn'), label0 = btn.textContent;
      btn.disabled = true; btn.textContent = '⏳ Saving…';
      let ok = false;
      try { ok = await store.save(); } finally { btn.disabled = false; btn.textContent = label0; }
      if (ok) { window.EME_ENV.track('scan_saved'); btn.textContent = '✓ Saved'; setTimeout(() => { if (!btn.disabled) btn.textContent = '💾 Save to planner'; }, 3000); }
    },
    download() {
      const blob = new Blob([SL.downloadJson(store.merged())], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'eme-horizon-scan.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  };

  /* ---------- can this device scan, and signing a phone in with a QR code (the wording and decisions are in js/qrlogin.js) ---------- */
  const device = (() => {
    let verdict = null, expiresAt = 0, timer = null;
    const setHidden = (id, h) => { $(id).hidden = h; };
    // A phone sends motion readings; a computer sends none (or one with nothing in it). iOS asks permission first, so it is taken to have them.
    const probe = () => new Promise(resolve => {
      const asks = typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
      let got = false;
      const on = e => { if (QL.isReading(e)) got = true; };
      if (asks || !window.isSecureContext) { resolve({ asksPermission: asks, gotReading: false }); return; }
      window.addEventListener('deviceorientationabsolute', on, true); window.addEventListener('deviceorientation', on, true);
      setTimeout(() => {
        window.removeEventListener('deviceorientationabsolute', on, true); window.removeEventListener('deviceorientation', on, true);
        resolve({ asksPermission: false, gotReading: got });
      }, 1500);
    });
    const cameraKinds = async () => { try { return (await navigator.mediaDevices.enumerateDevices()).map(d => d.kind); } catch (e) { return null; } };
    async function detect() {
      $('sensorMsg').textContent = QL.TEXT.checking;
      const motion = QL.motionAvailable(await probe()), hasApi = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
      const camera = QL.cameraAvailable({ hasApi, kinds: hasApi ? await cameraKinds() : null });
      verdict = QL.sensorVerdict({ camera, motion, secure: window.isSecureContext });
      $('startBtn').disabled = !verdict.ok; $('sensorMsg').textContent = verdict.ok ? '' : verdict.text;
      paint();
    }
    function paint() {
      const S = window.Sync, v = QL.cardView({ mode: S ? S.mode : 'none', status: S ? S.status : 'none', sensors: verdict });
      setHidden('phoneCard', v.kind === 'wait' || !v.text); $('phoneText').textContent = v.text;
      setHidden('phoneSignin', !v.link); if (v.link) { $('phoneSignin').href = v.link.href; $('phoneSignin').textContent = v.link.text; }
      setHidden('phoneShow', v.kind !== 'offer' || !$('phoneQr').hidden); $('phoneShow').textContent = expiresAt ? QL.TEXT.showNew : QL.TEXT.show;
    }
    function draw(text) {
      const m = QL.matrix(window.qrcode, text), quiet = 4, px = Math.max(3, Math.floor(300 / (m.length + 2 * quiet))), size = (m.length + 2 * quiet) * px, g = $('qrCanvas').getContext('2d');
      $('qrCanvas').width = $('qrCanvas').height = size; g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
      m.forEach((row, r) => row.forEach((dark, c) => { if (dark) g.fillRect((c + quiet) * px, (r + quiet) * px, px, px); }));
    }
    function tick() {
      const s = QL.secondsLeft(expiresAt, Date.now());
      if (s > 0) { $('qrTimer').textContent = QL.countdownText(s); return; }
      clearInterval(timer); setHidden('phoneQr', true); paint();
    }
    async function showQr() {
      const S = window.Sync, session = S.mode === 'session';
      setHidden('phoneErr', true); $('phoneShow').disabled = true;
      const made = session ? QL.madeCode(await S.handoff.create()) : { ok: true };
      $('phoneShow').disabled = false;
      if (!made.ok) { $('phoneErr').textContent = made.text; setHidden('phoneErr', false); return; }
      draw(QL.handoffUrl({ href: location.href, mode: S.mode, code: made.code, token: S.handoff.token() }));
      $('qrHint').textContent = QL.qrHint(S.mode); setHidden('phoneQr', false); clearInterval(timer); timer = null;
      expiresAt = session ? Date.now() + made.expiresIn * 1000 : 0;
      if (session) { tick(); timer = setInterval(tick, 500); } else $('qrTimer').textContent = '';
      paint();
    }
    // On the phone that scanned the code: ask first (a link must not sign you in to someone else's account by itself), then take the sign-in and reload.
    function phoneIn() {
      const S = window.Sync, plan = S.mode === 'session' ? QL.phonePlan({ hash: location.hash, signedIn: S.ready() }) : 'none';
      if (plan === 'none') return;
      const code = QL.codeFromHash(location.hash);
      history.replaceState(null, '', location.pathname + location.search);      // the code works once: do not leave it in the address bar
      if (plan === 'tidy') return;
      $('phoneInTitle').textContent = QL.TEXT.phoneTitle; $('phoneInText').textContent = QL.TEXT.phoneText;
      $('phoneInYes').textContent = QL.TEXT.phoneYes; $('phoneInNo').textContent = QL.TEXT.phoneNo; setHidden('phoneIn', false);
      $('phoneInNo').addEventListener('click', () => setHidden('phoneIn', true));
      $('phoneInYes').addEventListener('click', async () => {
        $('phoneInYes').disabled = true;
        const r = await S.handoff.redeem(code);
        if (r.ok) location.reload(); else { $('phoneInYes').disabled = false; setHidden('phoneIn', true); msg(QL.TEXT.phoneFailed, true); }
      });
    }
    function start() {
      $('phoneShow').addEventListener('click', showQr);
      if (window.Sync) window.Sync.onStatus(paint);
      detect();
    }
    return { start, phoneIn, paint };
  })();

  function init() {
    fov.restore();
    $('startBtn').addEventListener('click', sensors.start);
    $('pauseBtn').addEventListener('click', () => { st.paused = !st.paused; $('pauseBtn').textContent = st.paused ? '▶ Resume' : '⏸ Pause'; });
    $('tagBtns').addEventListener('click', e => {
      const b = e.target.closest('button[data-tag]'); if (!b) return;
      st.tag = b.dataset.tag === 'auto' ? null : +b.dataset.tag;
      [...$('tagBtns').children].forEach(x => x.classList.toggle('on', x === b));
    });
    $('resetBtn').addEventListener('click', () => { if (confirm('Throw away everything scanned so far?')) { scanner.reset(); st.accepted = 0; st.frames = 0; } });
    $('markBtn').addEventListener('click', calib.mark);
    $('calSun').addEventListener('click', () => calib.body('sun'));
    $('calMoon').addEventListener('click', () => calib.body('moon'));
    $('calLm').addEventListener('click', calib.landmark);
    $('gpsBtn').addEventListener('click', calib.gps);
    $('saveClose').addEventListener('click', () => $('saveDlg').close());
    $('saveBtn').addEventListener('click', store.onSave);
    $('dlBtn').addEventListener('click', store.download);
    $('fov').addEventListener('change', fov.save);
    $('fovBtn').addEventListener('click', fov.toggle);
    if (!window.isSecureContext) msg('This page is not on HTTPS, so the camera and motion sensors will be blocked. Open it from an https:// address.', true);
    store.fillTargets();
    setInterval(panoUi.preview, 1500);
    device.start();
    if (window.Sync) { window.Sync.mountButton($('menuBtn')); window.Sync.start().then(r => { if (r && r.changed) location.reload(); else { device.phoneIn(); device.paint(); } }); }
    window.__scan = { scanner, st, clf, pano, ai };
  }
  init();
})();
