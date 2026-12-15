/* Site manager: add / rename / relocate / duplicate / delete sites, and attach a saved scan as a site's obstruction profile. */
(function () {
  'use strict';
  const M = window.Model, ENV = window.EME_ENV || { key: k => k };
  const KEY = ENV.key('eme-planner-v1');
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const cloneHz = h => M.cloneHorizon(h);

  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } };
  let scans = [];   // saved scans listed from the backend (may be empty)
  let toastT;
  function toast(msg, isErr) { const t = $('toast'); t.textContent = msg; t.className = isErr ? 'err' : ''; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => { t.style.display = 'none'; }, 2600); }

  // Always re-read state, change it, validate lightly and write back, so the planner/scan pages in other tabs are not clobbered with stale copies.
  function mutate(fn) {
    const S = read(); S.sites = Array.isArray(S.sites) ? S.sites : [];
    const ok = fn(S);
    if (ok === false) return false;
    const act = S.activeSite && S.sites.find(s => s.id === S.activeSite);
    if (act) { S.lat = act.lat; S.lon = act.lon; S.horizon = cloneHz(act.horizon); }   // keep the working profile equal to the active site
    if (S.activeSite && !act) S.activeSite = null;
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save: ' + e.message, true); return false; }
    if (window.Sync) window.Sync.noteChange();
    render(); return true;
  }

  const stats = h => { const el = h.el; return { max: Math.max(...el), mean: el.reduce((a, b) => a + b, 0) / el.length }; };

  function drawHz(canvas, h) {
    const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth || 220, ht = canvas.clientHeight || 92;
    canvas.width = w * dpr; canvas.height = ht * dpr;
    const c = canvas.getContext('2d'); c.scale(dpr, dpr); c.clearRect(0, 0, w, ht);
    const top = 60, n = h.el.length, bw = w / n;
    c.strokeStyle = '#243044'; c.lineWidth = 1;
    for (const e of [15, 30, 45]) { const y = ht - (e / top) * ht; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    c.fillStyle = '#7a5b4f';
    h.el.forEach((e, i) => { const y = ht - Math.min(e, top) / top * ht; c.fillRect(i * bw, y, Math.ceil(bw), ht - y); });
    c.fillStyle = '#8aa'; c.font = '9px sans-serif';
    [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, a]) => c.fillText(t, a / 360 * w + 2, 10));
  }

  function card(s, S) {
    const st = stats(s.horizon), active = S.activeSite === s.id;
    return '<div class="site' + (active ? ' active' : '') + '" data-id="' + s.id + '"><div>' +
      '<h3>' + esc(s.name) + (active ? '<span class="tag">active</span>' : '') + '</h3>' +
      '<div class="fields">' +
      '<label>Name<input data-f="name" value="' + esc(s.name) + '" maxlength="60"></label>' +
      '<label>Locator or lat, lon<input data-f="loc" value="' + esc(M.latLonToLoc(s.lat, s.lon) + '  (' + s.lat.toFixed(4) + ', ' + s.lon.toFixed(4) + ')') + '"></label>' +
      '</div>' +
      '<div class="meta">Obstructions: highest ' + st.max.toFixed(0) + '°, average ' + st.mean.toFixed(1) + '° · ' + s.horizon.el.length + ' bins of ' + s.horizon.bin + '°</div>' +
      '<div class="meta bad" data-err></div>' +
      '<div class="acts">' +
      (active ? '' : '<button data-act="use">Make active</button>') +
      '<button data-act="edit" class="primary">Edit obstruction map</button>' +
      '<button data-act="dup">Duplicate</button>' +
      '<button data-act="attach">Use a saved scan…</button>' +
      '<button data-act="del">Delete</button></div>' +
      '<div class="acts" data-attach hidden><select data-scan></select><button data-act="attach-go" class="primary">Apply</button><label style="font-size:12px"><input type="checkbox" data-takeloc> also take its location</label></div>' +
      '</div><div><canvas></canvas></div></div>';
  }

  function render() {
    const S = read(), sites = Array.isArray(S.sites) ? S.sites : [];
    $('empty').hidden = sites.length > 0;
    $('list').innerHTML = sites.map(s => card(s, S)).join('');
    [...document.querySelectorAll('.site')].forEach(el => drawHz(el.querySelector('canvas'), sites.find(s => s.id === el.dataset.id).horizon));
  }

  function fillScanChoices() {
    const label = s => s.label + (s.maxEl != null ? ' · max ' + Math.round(s.maxEl) + '°' : '') + (s.lat != null ? ' · ' + M.latLonToLoc(s.lat, s.lon) : '');
    const opts = scans.map(s => '<option value="' + s.id + '">' + esc(label(s)) + '</option>').join('');
    $('nFrom').innerHTML = '<option value="flat">Flat horizon (0°) — fill in later</option>' + scans.map(s => '<option value="scan:' + s.id + '">Saved scan: ' + esc(label(s)) + '</option>').join('') +
      (read().horizon ? '<option value="working">Copy of the current working profile</option>' : '');
    document.querySelectorAll('[data-scan]').forEach(sel => { sel.innerHTML = opts || '<option value="">(no saved scans)</option>'; });
  }

  async function loadScan(id) {
    const r = await window.Sync.scans.get(id);
    if (!r.ok || !r.json) throw new Error('could not load that scan');
    return r.json;
  }

  // The obstruction profile a new site starts from: flat, a saved scan from the backend, or a copy of the working profile.
  async function startingHorizon(from) {
    if (from.startsWith('scan:')) return cloneHz(await loadScan(from.slice(5)));
    const w = from === 'working' ? read().horizon : null;
    return w ? cloneHz(w) : M.makeHorizon(5, 0);
  }
  async function addSite() {
    const name = $('nName').value.trim(), loc = M.parseLocation($('nLoc').value), err = $('nErr'); err.textContent = '';
    if (!name) { err.textContent = 'Give the site a name.'; return; }
    if (!loc) { err.textContent = 'Enter a locator (IO82xj) or "lat, lon".'; return; }
    let hz;
    try { hz = await startingHorizon($('nFrom').value); } catch (e) { err.textContent = e.message; return; }
    if (mutate(S => { S.sites.push({ id: newId(), name: name.slice(0, 60), lat: loc.lat, lon: loc.lon, horizon: hz }); })) {
      $('nName').value = ''; $('nLoc').value = ''; toast('Site added');
    }
  }
  function renameSite(el, id, input) {
    const v = input.value.trim();
    if (!v) { el.querySelector('[data-err]').textContent = 'Name cannot be empty.'; render(); return; }
    mutate(S => { S.sites.find(s => s.id === id).name = v.slice(0, 60); }); toast('Renamed');
  }
  function relocateSite(el, id, input) {
    const loc = M.parseLocation(input.value.replace(/\(.*\)/, '').trim());
    if (!loc) { el.querySelector('[data-err]').textContent = 'Not a valid locator or "lat, lon".'; return; }
    mutate(S => { const s = S.sites.find(x => x.id === id); s.lat = loc.lat; s.lon = loc.lon; }); toast('Location updated');
  }
  function onListChange(e) {
    const el = e.target.closest('.site'); if (!el || !e.target.dataset.f) return;
    const f = e.target.dataset.f; el.querySelector('[data-err]').textContent = '';
    if (f === 'name') renameSite(el, el.dataset.id, e.target);
    else if (f === 'loc') relocateSite(el, el.dataset.id, e.target);
  }
  // What each button on a site card does: (card element, site id, site) -> maybe a promise.
  const ACTIONS = {
    use: (el, id, s) => { mutate(S2 => { S2.activeSite = id; }); toast('Active site: ' + s.name); },
    // The obstruction page edits the active site, so make this one active first, then open the page.
    edit: (el, id) => { if (mutate(S2 => { S2.activeSite = id; })) window.location.href = 'obstructions.html'; },
    dup: (el, id, s) => { mutate(S2 => { S2.sites.push({ id: newId(), name: (s.name + ' copy').slice(0, 60), lat: s.lat, lon: s.lon, horizon: cloneHz(s.horizon) }); }); toast('Duplicated'); },
    del: (el, id, s) => {
      if (!confirm('Delete the site "' + s.name + '"?\n\nIts obstruction profile is removed from the planner. Saved scans stay in the backend, and the server keeps automatic snapshots.')) return;
      mutate(S2 => { S2.sites = S2.sites.filter(x => x.id !== id); if (S2.activeSite === id) S2.activeSite = null; }); toast('Deleted "' + s.name + '"');
    },
    attach: el => {
      if (!window.Sync || !window.Sync.ready()) { toast('Needs the backend (sign in first) to list saved scans.', true); return; }
      const box = el.querySelector('[data-attach]'); box.hidden = !box.hidden;
    },
    'attach-go': async (el, id) => {
      const sid = el.querySelector('[data-scan]').value; if (!sid) return;
      try {
        const sc = await loadScan(sid), takeLoc = el.querySelector('[data-takeloc]').checked && sc.lat != null;
        if (mutate(S2 => { const t = S2.sites.find(x => x.id === id); t.horizon = cloneHz(sc); if (takeLoc) { t.lat = sc.lat; t.lon = sc.lon; } })) toast('Applied "' + sc.label + '"');
      } catch (er) { toast(er.message, true); }
    }
  };
  async function onListClick(e) {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const el = b.closest('.site'), id = el.dataset.id, s = (read().sites || []).find(x => x.id === id), act = ACTIONS[b.dataset.act];
    if (s && act) await act(el, id, s);
  }
  function bind() {
    $('nAdd').addEventListener('click', addSite);
    $('list').addEventListener('change', onListChange);
    $('list').addEventListener('click', onListClick);
    window.addEventListener('storage', e => { if (e.key === KEY) render(); });
  }

  async function init() {
    bind(); render();
    if (window.Sync) {
      window.Sync.mountButton($('menuBtn'));
      const r = await window.Sync.start(); if (r && r.changed) { render(); }
      if (window.Sync.ready()) { try { const l = await window.Sync.scans.list(); if (l.ok && Array.isArray(l.json)) scans = l.json; } catch (e) { /* ignore */ } }
    }
    fillScanChoices(); render(); fillScanChoices();
    new MutationObserver(fillScanChoices).observe($('list'), { childList: true });
  }
  init();
})();
