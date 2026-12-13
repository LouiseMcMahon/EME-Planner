/* QSO map page script: reads your saved settings, works out the map with QsoMap, draws it, and turns a click into a DX station for the planner. */
(function () {
  'use strict';
  const M = window.Model, AS = window.AppState, QM = window.QsoMap, T = AS.time, STEP = 2;
  const $ = id => document.getElementById(id), ENV = window.EME_ENV || { key: k => k }, KEY = ENV.key('eme-planner-v1');
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  const S = AS.fromSaved(read());
  const save = () => { AS.syncSite(S); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } if (window.Sync) window.Sync.noteChange(); };
  const view = { cov: null, geo: null };

  function compute() {
    const start = T.dayStart(Date.now(), S.tz), me = AS.meFor(S, S.lat, S.lon, S.horizon);
    const samples = M.analyze({ start, days: S.days, stepMin: STEP, me, dx: null, freq: S.freq, sunKeep: S.sunKeep });
    view.cov = QM.coverage(samples, { stepMin: STEP, dxMinEl: S.dxMinEl });
  }
  function draw() {
    const cv = $('qsomap'), w = cv.clientWidth || 600, h = Math.round(w / 2), dpr = window.devicePixelRatio || 1;
    cv.style.height = h + 'px'; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    view.geo = QM.geometry(w, h);
    QM.draw(ctx, view.geo, { cov: view.cov, land: window.WorldMapData.rings, me: S, stations: S.stations, sel: S.dxSel });
    $('mapHint').textContent = QM.summary(view.cov, S.days, S.dxMinEl); $('mapKey').innerHTML = QM.legendHtml(view.cov.mine);
  }
  function at(e, fn) { const r = $('qsomap').getBoundingClientRect(); if (view.cov) fn(view.geo.Lat(e.clientY - r.top), view.geo.Lon(e.clientX - r.left)); }

  $('qsomap').addEventListener('pointermove', e => at(e, (la, lo) => { $('mapReadout').textContent = QM.readout(view.cov, la, lo, S.days); }));
  $('qsomap').addEventListener('click', e => at(e, (la, lo) => { QM.place(S, la, lo); save(); location.href = 'index.html#mutualCard'; }));
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (view.cov) draw(); }, 100); });
  setTimeout(() => { compute(); draw(); }, 30);
  if (window.Sync) { window.Sync.mountButton($('syncBtn')); window.Sync.start().then(r => { if (r && r.changed) location.reload(); }); }
})();
