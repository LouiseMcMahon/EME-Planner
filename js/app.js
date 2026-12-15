/* EME Planner page script: reads the inputs, calls the logic modules (AppState, PageView, LinkView, SkyDraw, DayDraw, ...) and draws or stores what they return. */
(function () {
  'use strict';
  const A = window.Astro, M = window.Model, Link = window.Link, PV = window.PlanView, PG = window.PageView, LV = window.LinkView, LC = window.LinkCalc, SR = window.ShowRules, MB = window.ModeBand;
  const AS = window.AppState, SS = window.SkedShare, SV = window.SkedView, SL = window.SkedLoss, SD = window.SkyDraw, DD = window.DayDraw, T = AS.time, clamp = AS.clamp, DAY = AS.DAY;
  const $ = id => document.getElementById(id), ENV = window.EME_ENV || { key: k => k };
  const STORE_KEY = ENV.key('eme-planner-v1'), SKYPH_KEY = ENV.key('eme-skyphoto'), SKYLAB_KEY = ENV.key('eme-skylabels'), STEP = 2, perDay = () => 1440 / STEP;
  const savedRaw = localStorage.getItem(STORE_KEY), TOUR_KEY = ENV.key('eme-tour');   // savedRaw: is this a returning user? (decided before anything is saved)
  const S = AS.fromSaved((() => { try { return JSON.parse(savedRaw || 'null'); } catch (e) { return null; } })());
  const run = { samples: [], passes: [], mutuals: [], startMs: 0, scrubT: Date.now() }, ion = { io: null, busy: false, msg: '' };
  // The start-date calendar (flatpickr, vendored in js/vendor/): it works in plain 'YYYY-MM-DD' days, which are the days of the chosen time zone.
  const startPicker = window.flatpickr($('startDate'), { disableMobile: true, dateFormat: 'Y-m-d', locale: { firstDayOfWeek: 1 }, positionElement: $('startBtn'),
    onChange: (dates, str) => { S.startDate = str; save(); run.scrubT = 0; recompute(); } });
  const save = () => {
    AS.syncSite(S);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
    if (window.Sync) window.Sync.noteChange();
  };
  const dx = () => AS.stations.selected(S), fmtD = t => T.date(t, S.tz), fmtT = t => T.hhmm(t, S.tz);
  const selDay = () => clamp(Math.floor((run.scrubT - run.startMs) / DAY), 0, S.days - 1), dayMin = () => (run.scrubT - run.startMs - selDay() * DAY) / 60000;
  const dayFrac = () => (run.scrubT - run.startMs - selDay() * DAY) / DAY, linkCtx = () => ({ S, dx: dx(), iono: ion.io });
  const idxAt = t => clamp(Math.round((t - run.startMs) / (STEP * 60000)), 0, run.samples.length - 1), sampleAt = t => run.samples[idxAt(t)];
  // How much loss each mutual moment has compared with the best one (SkedLoss), recomputed only when the samples or your antenna change.
  const skedCache = SL.cache(), sked = () => (dx() ? skedCache.get(run.samples, SL.options(S, (S.ants || {})[S.freq], dx())) : null);
  const val = (id, v) => { $(id).value = v === undefined || v === null ? '' : v; }, wire = list => list.forEach(([id, ev, fn]) => $(id).addEventListener(ev, fn));
  const edit = fn => () => { fn(); save(); recompute(); };

  function recompute() {
    run.startMs = T.startFor(S, Date.now());
    const d = dx(), me = AS.meFor(S, S.lat, S.lon, S.horizon);
    const own = M.analyze({ start: run.startMs, days: S.days, stepMin: STEP, me, dx: d ? { lat: d.lat, lon: d.lon, minEl: S.dxMinEl } : null, freq: S.freq, sunKeep: S.sunKeep });
    // a station that was shared with you is seen through its own obstructions, not a flat horizon
    run.samples = d && d.view ? SS.withPartner(own, d.view, { start: run.startMs, days: S.days, stepMin: STEP, freq: S.freq, sunKeep: S.sunKeep }) : own;
    run.passes = M.windows(run.samples, STEP, s => s.state === 3, S.freq, me);
    run.mutuals = d ? M.windows(run.samples, STEP, s => s.mutual, S.freq, me) : [];
    run.scrubT = clamp(run.scrubT, run.startMs, run.startMs + S.days * DAY - 1);
    render.all();
  }

  /* ---------------- charts ---------------- */
  const chart = {
    geo: null, photo: { bd: null, id: null },
    setup(cv, h) {
      const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 600;
      cv.style.height = h + 'px'; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx, w, h };
    },
    // The panorama picture of the active site (if it has one), shown on request behind the noise map
    syncPhoto() {
      const ph = S.horizon && S.horizon.photo, row = $('skyPhRow'), p = this.photo;
      row.style.display = ph ? 'flex' : 'none';
      if (!ph) { p.bd = null; p.id = null; }
      if (!ph || !$('skyPhoto').checked || p.id === ph.id) return;
      p.id = ph.id; p.bd = null;
      window.Backdrop.get(ph).then(b => { if (p.id !== ph.id) return; if (b) { p.bd = b; this.sky(); } else p.id = null; });
    },
    sky() {
      this.syncPhoto();
      const cv = $('sky'), { ctx, w, h } = this.setup(cv, clamp(Math.round(cv.clientWidth * 0.36), 260, 460)), bd = this.photo.bd, i0 = selDay() * perDay();
      this.geo = SD.geometry(w, h);
      SD.sky(ctx, this.geo, { lat: S.lat, lst: this.lst(), freq: S.freq, beam: S.beam, samples: run.samples, i0, i1: i0 + perDay(), cur: sampleAt(run.scrubT), horizon: S.horizon,
        margin: S.margin, minEl: S.minEl, sunKeep: S.sunKeep, labels: $('skyLabels').checked, features: PV.featurePositions(S.lat, this.lst()), loops: window.SkyFeatures.loops,
        photo: bd && $('skyPhoto').checked ? (c, rect) => window.Backdrop.draw(c, bd, rect, SD.MAXEL, 1) : null });
    },
    lst: () => A.gmstDeg(A.julian(run.scrubT)) + S.lon,
    detail() {
      const { ctx, w, h } = this.setup($('detail'), 230), d = dx();
      DD.detail(ctx, w, h, { samples: run.samples, i0: selDay() * perDay(), cnt: perDay(), scrubFrac: dayFrac(), dxName: d && d.name });
    },
    timeline() {
      const h = DD.timelineHeight(S.days), { ctx, w } = this.setup($('timeline'), h);
      DD.timeline(ctx, w, h, { samples: run.samples, days: S.days, cnt: perDay(), selDay: selDay(), scrubFrac: dayFrac(), nowFrac: (Date.now() - run.startMs) / DAY,
        hasDx: !!dx(), dxMinEl: S.dxMinEl, dayLabel: day => fmtD(run.startMs + day * DAY), mutualCol: dx() && sked().colors });
    },
    all() { this.sky(); this.detail(); this.timeline(); },
  };

  /* ---------------- what is on the page ---------------- */
  const render = {
    ant() {
      const a = (S.ants || {})[S.freq] || {};
      $('antBand').textContent = '— ' + S.freq + ' MHz';
      for (const [id, key] of [['antGain', 'gain'], ['antPw', 'pw'], ['antTx', 'txLoss'], ['antRx', 'rxLoss'], ['antNf', 'nf'], ['antH', 'hM'], ['antPe', 'pointErr']]) val(id, a[key]);
      $('dish').value = a.dish || ''; $('antPol').value = LC.polOf(a, S.freq); $('antHint').textContent = PG.antHint(S, a);
    },
    shown() {
      const a = (S.ants || {})[S.freq], vis = (id, on) => { $(id).style.display = on ? '' : 'none'; }, ground = SR.groundShown(S, a);
      vis('wxRow', SR.weatherShown(S)); vis('groundLbl', ground); vis('roughLbl', ground); vis('antHLbl', ground); vis('antPeLbl', SR.pointingShown(S, a));
    },
    link() {
      if (!run.samples.length) return;
      const lk = AS.linkOf(S), mb = MB.view(Link.MODES, Link.Q65_ADVICE, S.freq, lk.mode);
      if (mb.mode !== lk.mode) { lk.mode = mb.mode; S.link = lk; save(); }
      if ($('lkMode').dataset.band !== String(S.freq)) { $('lkMode').innerHTML = mb.html; $('lkMode').dataset.band = S.freq; }
      $('lkMode').value = lk.mode; $('lkPartner').value = lk.partner; $('lkPGain').value = lk.pGain; $('lkPPw').value = lk.pPw; $('lkBw').value = lk.bw; $('lkSnr').value = lk.snr;
      $('lkCustomRow').style.display = lk.partner === 'custom' ? '' : 'none'; $('lkCustomMode').style.display = lk.mode === 'custom' ? '' : 'none';
      this.shown();
      const r = LV.card(linkCtx(), sampleAt(run.scrubT), (S.ants || {})[S.freq], lk, AS.modeOf(lk, Link.MODES), ion.msg);
      $('linkOut').innerHTML = r.html;
      if (r.needIono) setTimeout(loadIono, 0);
    },
    now() {
      this.link();
      const s = sampleAt(run.scrubT), d = dx(), nv = PV.nowVerdict(s, d, S), v = $('verdict');
      $('atTime').textContent = fmtD(run.scrubT) + ' ' + fmtT(run.scrubT) + ' ' + T.label(S.tz);
      $('nowGrid').innerHTML = PG.nowGrid(s, d, S, A.dopplerHz(run.scrubT, S.lat, S.lon, S.freq), A.moonIllum(A.julian(run.scrubT)));
      v.className = 'verdict ' + nv.cls; v.textContent = nv.msg + (sked() ? SL.note(sked().excess[idxAt(run.scrubT)]) : '');
    },
    fields() { AS.fieldValues(S).forEach(([id, v]) => val(id, v)); $('beamHint').textContent = PG.beamHint(S); this.ant(); },
    lists() {
      $('siteSel').innerHTML = PG.siteOptions(S); $('siteSel').value = S.activeSite || '';
      $('dxList').innerHTML = PG.dxListHtml(S);
      // with a sked partner picked, only the mutual windows are shown
      $('mutualCard').style.display = dx() ? '' : 'none'; $('passCard').style.display = dx() ? 'none' : ''; $('mutualName').textContent = dx() ? dx().name : '—';
      $('tlLegend').innerHTML = PG.legend.timeline(!!dx()); $('skyLegend').innerHTML = PG.legend.sky();
      $('locHint').textContent = 'Maidenhead: ' + M.latLonToLoc(S.lat, S.lon);
    },
    day() {
      $('skyDay').textContent = '— ' + fmtD(run.startMs + selDay() * DAY);
      $('scrub').value = Math.round(dayMin());
      const today = T.dayStart(Date.now(), S.tz);
      startPicker.set('minDate', T.isoDate(today, S.tz)); startPicker.set('maxDate', T.isoDate(today + AS.MAX_AHEAD * DAY, S.tz)); startPicker.setDate(T.isoDate(run.startMs, S.tz), false);
      $('startBtn').textContent = '📅 ' + T.dateYear(run.startMs, S.tz);
    },
    all() {
      this.fields(); this.lists(); this.now(); this.day(); chart.all();
      const f = { fmtD, fmtT, tzLabel: T.label(S.tz) };
      $('passTable').innerHTML = PG.windowsTable(run.passes, false, f); $('mutualTable').innerHTML = PG.windowsTable(run.mutuals, true, f);
      $('obsSummary').textContent = PG.obsSummary(S); $('rulesNote').textContent = PG.rulesNote(S, AS.defaults());
    },
    fast() { this.now(); chart.all(); this.day(); },
  };

  // Faraday rotation prototype: opt-in, needs the backend to fetch NOAA's global maps (nothing about you is sent)
  async function loadIono() {
    if (ion.busy || ion.io) return;
    ion.busy = true; ion.msg = 'Loading global ionosphere maps through your backend…'; render.link();
    try {
      const r = await window.Sync.iono();
      if (r.ok && r.json && r.json.maps) { ion.io = new window.Faraday.Iono(r.json); ion.msg = ''; } else ion.msg = AS.ionMsg(r);
    } catch (e) { ion.msg = 'The backend is not reachable, so there is no ionosphere data.'; }
    ion.busy = false; render.link();
  }

  /* ---------------- inputs ---------------- */
  const settings = {
    num: (id, key, after) => () => { const v = AS.clean.num(parseFloat($(id).value)); if (v !== undefined) { S[key] = v; save(); (after || recompute)(); } },
    sunKeep() { S.sunKeepUser = true; recompute(); },
    beamSet() {
      AS.setBeam(S, S.beam, Link.sunKeepDefault); $('sunKeep').value = S.sunKeep; save(); $('beamHint').textContent = PG.beamHint(S); chart.sky(); recompute();
    },
    // dish diameter -> beamwidth and gain, about 70 x wavelength / diameter (a rule of thumb for a typical illuminated dish)
    dish() {
      const D = parseFloat($('dish').value); if (!(D > 0)) return;
      AS.setDish(S, D, PG.dishSettings(D, S.freq)); $('beam').value = S.beam; save(); render.ant(); $('beamHint').textContent = PG.beamHint(S); chart.sky(); recompute();
    },
    pick(key, clean, after) { const v = clean(parseFloat($(key.id).value)); if (v !== undefined) { S[key.k] = v; save(); (after || recompute)(); } },
    loc() {
      const p = M.parseLocation($('loc').value), h = $('locHint');
      if (p) { S.lat = p.lat; S.lon = p.lon; save(); h.className = 'hint'; recompute(); } else { h.className = 'hint err'; h.textContent = 'Not a valid locator or "lat, lon"'; }
    },
    band() { AS.setBand(S, +$('band').value, Link.sunKeepDefault); save(); $('beamHint').textContent = PG.beamHint(S); recompute(); },
    // Back to today: the timeline starts today again and the cursor goes to the current time.
    today() { S.startDate = ''; save(); run.scrubT = Date.now(); recompute(); },
    text: (id, key) => edit(() => { S[key] = $(id).value; }),
    count: (id, key) => edit(() => { S[key] = +$(id).value; }),
    bind() {
      for (const [id, key, after] of [['minEl', 'minEl'], ['margin', 'margin'], ['sunKeep', 'sunKeep', settings.sunKeep], ['dxMinEl', 'dxMinEl'], ['maxLoss', 'maxLoss'], ['beam', 'beam', settings.beamSet]]) $(id).addEventListener('change', settings.num(id, key, after));
      wire([['dish', 'change', settings.dish], ['season', 'change', settings.text('season', 'season')], ['days', 'change', settings.count('days', 'days')], ['tz', 'change', settings.text('tz', 'tz')],
        ['lat', 'change', () => settings.pick({ id: 'lat', k: 'lat' }, AS.clean.latitude)], ['lon', 'change', () => settings.pick({ id: 'lon', k: 'lon' }, AS.clean.longitude)],
        ['loc', 'change', settings.loc], ['band', 'change', settings.band], ['nowBtn', 'click', settings.today], ['startToday', 'click', settings.today], ['startBtn', 'click', () => startPicker.open()]]);
    },
  };

  // Antenna fields, weather, ground and the link-budget controls
  const linkInputs = {
    ant: (id, key) => () => { const v = AS.clean.field(parseFloat($(id).value)), a = AS.antFor(S); if (v === undefined) delete a[key]; else a[key] = v; save(); render.fast(); },
    wx: (id, key) => () => { const v = AS.clean.field(parseFloat($(id).value), true); S.wx = S.wx || {}; if (v === undefined) delete S.wx[key]; else S.wx[key] = v; save(); render.link(); },
    lk() { S.link = AS.linkOf(S); return S.link; },
    pick: (id, key) => () => { const v = parseFloat($(id).value); if (!isNaN(v)) { linkInputs.lk()[key] = v; save(); render.link(); } },
    chosen: id => () => { linkInputs.lk()[id === 'lkMode' ? 'mode' : 'partner'] = $(id).value; if (id === 'lkMode') linkInputs.lk().chosen = true; save(); render.link(); },
    bind() {
      document.addEventListener('click', e => { if (e.target && e.target.id === 'faraBtn') { S.faraday = true; save(); render.link(); window.EME_ENV.track('faraday_on'); } });
      for (const [id, key] of [['antGain', 'gain'], ['antPw', 'pw'], ['antTx', 'txLoss'], ['antRx', 'rxLoss'], ['antNf', 'nf'], ['antH', 'hM'], ['antPe', 'pointErr']]) $(id).addEventListener('change', linkInputs.ant(id, key));
      for (const [id, key] of [['wxRain', 'rain'], ['wxCloud', 'cloud'], ['wxRainH', 'rainH']]) $(id).addEventListener('change', linkInputs.wx(id, key));
      for (const [id, key] of [['lkPGain', 'pGain'], ['lkPPw', 'pPw'], ['lkBw', 'bw'], ['lkSnr', 'snr']]) $(id).addEventListener('change', linkInputs.pick(id, key));
      // station height changes refraction, so the Moon track is recomputed; ground type and roughness only change the link budget
      wire([['antPol', 'change', () => { AS.antFor(S).pol = $('antPol').value; save(); render.fast(); }],
        ['altM', 'change', edit(() => { S.altM = AS.clean.altitude(parseFloat($('altM').value)); })], ['ground', 'change', () => { S.ground = $('ground').value; save(); render.link(); }],
        ['roughM', 'change', () => { S.roughM = AS.clean.roughness(parseFloat($('roughM').value)); save(); render.link(); }],
        ['lkMode', 'change', linkInputs.chosen('lkMode')], ['lkPartner', 'change', linkInputs.chosen('lkPartner')]]);
    },
  };

  // DX station add, with optional QRZ lookup (the locator box is always editable and never overwritten once you type in it)
  const qrz = {
    auto: false, busy: null,
    msg(t, cls) { $('dxHint').className = 'hint' + (cls ? ' ' + cls : ''); $('dxHint').textContent = t; },
    typed: () => !!$('dxLoc').value.trim(),
    async ask(call) {
      try { window.EME_ENV.track('qrz_lookup'); return await window.Sync.qrz(call); } catch (e) { this.msg('Could not reach the backend for the QRZ lookup. Enter the locator by hand.', 'err'); return null; }
    },
    async fill() {
      const call = $('dxName').value.trim().toUpperCase();
      if (this.auto) { $('dxLoc').value = ''; this.auto = false; }       // never leave another callsign's auto-filled location behind
      if (!PG.looksLikeCall(call) || !window.Sync || !window.Sync.ready() || this.typed()) return null;   // typed a location: leave it alone
      this.msg('Looking up ' + call + ' on QRZ…');
      const r = await this.ask(call);
      if (!r || $('dxName').value.trim().toUpperCase() !== call || this.typed()) return null;   // failed, or the name changed while waiting
      const res = PG.qrzResult(r); this.msg(res.text, res.cls);
      if (res.pos) { $('dxLoc').value = res.pos.lat.toFixed(4) + ', ' + res.pos.lon.toFixed(4); this.auto = true; }
      return res.pos;
    },
    async add() {
      if (this.busy) await this.busy;
      if (!this.typed()) await this.fill();
      const p = M.parseLocation($('dxLoc').value), name = $('dxName').value.trim() || ('DX' + (S.stations.length + 1));
      if (!p) { this.msg(PG.dxAddHint(!!(window.Sync && window.Sync.ready())), 'err'); return; }
      this.msg(''); AS.stations.add(S, name, p, this.auto ? 'qrz' : 'manual');
      $('dxName').value = ''; $('dxLoc').value = ''; this.auto = false; save(); recompute();
    },
    click(e) {
      const del = e.target.closest('[data-del]'), li = e.target.closest('li[data-i]');
      if (AS.stations.click(S, del && +del.dataset.del, li && +li.dataset.i)) { save(); recompute(); }
    },
    bind() { wire([['dxLoc', 'input', () => { qrz.auto = false; }], ['dxName', 'change', () => { qrz.busy = qrz.fill(); }], ['dxAdd', 'click', () => qrz.add()],
    ['dxLoc', 'keydown', e => { if (e.key === 'Enter') $('dxAdd').click(); }], ['dxList', 'click', e => qrz.click(e)],
    ['dxName', 'keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('dxName').dispatchEvent(new Event('change')); } }]]); },
  };

  // Moving through time: scrub slider, timeline, window rows, pointer read-out on the sky chart, resize, clock
  const timeInputs = {
    scrub() { run.scrubT = run.startMs + selDay() * DAY + (+$('scrub').value) * 60000; render.fast(); },
    timeline(e) {
      const r = $('timeline').getBoundingClientRect(), pick = DD.timelinePick(e.clientX - r.left, e.clientY - r.top, r.width, S.days);
      if (!pick) return;
      run.scrubT = run.startMs + pick.day * DAY + pick.minutes * 60000; render.fast();
    },
    row(e) { const tr = e.target.closest('tr[data-t]'); if (tr) { run.scrubT = +tr.dataset.t; render.fast(); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
    pointer(e) {
      const g = chart.geo, r = $('sky').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (x < g.ml || x > g.ml + g.pw || y < g.mt || y > g.mt + g.ph) return;
      $('skyReadout').textContent = PG.skyReadout(S, g.Az(x), g.El(y), chart.lst(), $('skyLabels').checked);
    },
    clock: () => { $('clock').textContent = new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC'; },
    bind() {
      wire([['scrub', 'input', timeInputs.scrub], ['timeline', 'click', timeInputs.timeline], ['passTable', 'click', timeInputs.row], ['mutualTable', 'click', timeInputs.row], ['sky', 'pointermove', timeInputs.pointer]]);
      let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { chart.all(); }, 100); });
      setInterval(timeInputs.clock, 1000); timeInputs.clock();
    },
  };

  // Sites: save several locations and compare them
  const sites = {
    use(id) { if (AS.sites.use(S, id)) { save(); recompute(); } },
    save() {
      const name = (prompt('Name for this site (e.g. Back garden, Front drive, Allotment):', S.activeSite ? '' : 'Back garden') || '').trim();
      if (!name) return;
      AS.sites.add(S, name, Date.now().toString(36) + Math.random().toString(36).slice(2, 5)); save(); recompute(); window.EME_ENV.track('site_saved');
    },
    compute() {
      const tbl = $('cmpTable'), hint = $('cmpHint'), days = +$('cmpDays').value, d = dx(), list = PG.compare.rows(S);
      if (!list.length) { tbl.innerHTML = PG.compare.empty(); hint.textContent = ''; return; }
      hint.textContent = 'Computing…';
      setTimeout(() => {
        const out = LC.rankSites(list, r => LC.siteStats(S, (la, lo, hz) => AS.meFor(S, la, lo, hz), r.site, days, d, run.startMs), !!d);
        hint.textContent = PG.compare.hint(out.length, d, days); tbl.innerHTML = PG.compare.table(out, d, S.activeSite);
      }, 30);
    },
    click(e) {
      const u = e.target.closest('[data-use]'), d = e.target.closest('[data-del]'), s = d && S.sites.find(x => x.id === d.dataset.del);
      if (u) { this.use(u.dataset.use); $('siteDlg').close(); }
      else if (s && confirm('Delete the site "' + s.name + '"? Its scans stay saved under Saved profiles.')) { AS.sites.remove(S, s.id); save(); recompute(); this.compute(); }
    },
    bind() { wire([['siteSel', 'change', () => sites.use($('siteSel').value)], ['siteSave', 'click', () => sites.save()], ['siteCmp', 'click', () => { $('siteDlg').showModal(); sites.compute(); }],
    ['siteClose', 'click', () => $('siteDlg').close()], ['cmpDays', 'change', () => sites.compute()], ['cmpTable', 'click', e => sites.click(e)]]); },
  };

  // The guided tour (steps and decisions: js/tour.js; popovers: vendored Driver.js). Only the outcome (done or skipped) is remembered, on this device.
  const tour = {
    saved() { try { return JSON.parse(localStorage.getItem(TOUR_KEY) || 'null'); } catch (e) { return null; } },
    remember(outcome) { try { localStorage.setItem(TOUR_KEY, JSON.stringify(Tour.nextState(outcome))); } catch (e) { /* ignore */ } },
    // The welcome popover gets a second button to skip the whole tour.
    addSkip(pop, d) {
      const b = document.createElement('button'); b.type = 'button'; b.id = 'tourSkip'; b.textContent = Tour.LABELS.skip; b.className = 'driver-popover-footer-btn';
      b.addEventListener('click', () => { tour.remember('skipped'); d.destroy(); }); pop.footerButtons.prepend(b);
    },
    start() {
      const list = Tour.popoverList(Tour.WELCOME, Tour.STEPS, sel => document.querySelector(sel), { welcome: p => tour.addSkip(p, d) });
      const d = window.driver.js.driver(Object.assign(Tour.driverOptions(list), { onDestroyStarted: () => { tour.remember(Tour.outcomeOnClose(d.isLastStep())); d.destroy(); } }));
      d.drive();
    },
    init() {
      $('tourBtn').addEventListener('click', () => tour.start());
      if (Tour.shouldAutoStart({ saved: tour.saved(), hasSavedPlanner: savedRaw !== null })) tour.start();
    },
  };

  // Opened from a shared link (?c=code): add that station to the DX list, selected, and say what to do next. The link is then dropped from the address.
  async function joinShared() {
    const q = new URLSearchParams(location.search), code = q.get('c'), bar = $('sharedBar');
    if (!code) return;
    try {
      const r = await fetch('api/shared/' + encodeURIComponent(code), { cache: 'no-store' }), view = await r.json();
      if (!r.ok) throw new Error(view.error);
      SS.addShared(S, view, code); save(); recompute(); bar.textContent = SV.joinedText(view); $('mutualCard').scrollIntoView();
    } catch (e) { bar.textContent = SV.joinFailed; }
    bar.hidden = false; q.delete('c');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
  }

  function init() {
    [settings, linkInputs, qrz, timeInputs, sites].forEach(o => o.bind());
    for (const [id, key] of [['skyLabels', SKYLAB_KEY], ['skyPhoto', SKYPH_KEY]]) {
      $(id).checked = localStorage.getItem(key) !== '0';   // on by default; your choice to hide it is remembered
      $(id).addEventListener('change', () => { localStorage.setItem(key, $(id).checked ? '1' : '0'); chart.sky(); });
    }
    recompute();
    tour.init();
    if (location.hash === '#mutualCard' && dx()) $('mutualCard').scrollIntoView();   // arriving from a click on the QSO map
    if (window.Sync) { window.Sync.mountButton($('menuBtn')); window.Sync.start().then(r => { if (r && r.changed) location.reload(); else { chart.photo.id = null; chart.sky(); joinShared(); } }); } else joinShared();
    // keep the day rollover honest if the page is left open
    setInterval(() => { if (T.startFor(S, Date.now()) !== run.startMs) recompute(); }, 60000);
    window.__eme = { get state() { return S; }, get samples() { return run.samples; }, get passes() { return run.passes; } };
  }
  init();
})();
