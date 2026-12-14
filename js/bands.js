/* All-bands antenna table page: reads the fields, calls BandTable, and saves to the same storage as the planner. */
(function () {
  'use strict';
  const ENV = window.EME_ENV || { key: k => k }, KEY = ENV.key('eme-planner-v1');
  const BT = window.BandTable, PG = window.PageView, Link = window.Link;
  const ctx = { dishSettings: PG.dishSettings, keepOut: Link.sunKeepDefault };
  const $ = id => document.getElementById(id);
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
  const S0 = () => window.AppState.fromSaved(read());
  function render() { $('table').innerHTML = BT.tableHtml(S0()); }
  // Re-read the saved settings, change them, write back (so other tabs' newer edits are not overwritten).
  function mutate(fn) {
    const S = S0(); fn(S);
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { const t = $('toast'); t.textContent = 'Could not save: ' + e.message; t.style.display = 'block'; return; }
    if (window.Sync) window.Sync.noteChange();
    render();
  }
  $('table').addEventListener('change', e => { const t = e.target, f = +t.dataset.f; if (f) mutate(S => BT.edit(S, f, t.dataset.k, t.value, ctx)); });
  render();
  if (window.Sync) { window.Sync.mountButton($('syncBtn')); window.Sync.start().then(r => { if (r && r.changed) render(); }); }
})();
