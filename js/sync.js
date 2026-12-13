/* Client sync with the EME Planner backend. Works offline: localStorage stays the working copy,
 * the server is the durable, shared copy. If there is no backend (static hosting) everything is a no-op. */
(function (root) {
  'use strict';
  const ENV = root.EME_ENV || { sandbox: false, key: k => k };
  const KEY = ENV.key('eme-planner-v1'), CFG = ENV.key('eme-sync');
  const defCfg = () => ({ token: '', rev: 0, dirty: false, last: null });
  // in sandbox mode the sign-in token may be borrowed from the real config (read only); everything else is separate
  const realToken = () => { try { return JSON.parse(localStorage.getItem('eme-sync') || '{}').token || ''; } catch (e) { return ''; } };
  const cfg = () => {
    let c; try { c = Object.assign(defCfg(), JSON.parse(localStorage.getItem(CFG) || '{}')); } catch (e) { c = defCfg(); }
    if (ENV.sandbox && !c.token) c.token = realToken();
    return c;
  };
  const setCfg = c => localStorage.setItem(CFG, JSON.stringify(c));
  let available = false, status = 'unknown', timer = null;
  const listeners = [];
  const setStatus = (s, detail) => { status = s; listeners.forEach(f => f(s, detail)); };

  async function api(method, path, body) {
    const r = await fetch('api/' + path, {
      method, cache: 'no-store',
      headers: Object.assign({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg().token }, ENV.sandbox ? { 'X-EME-Sandbox': '1' } : {}),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let json = null; try { json = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, ok: r.ok, json };
  }

  async function init() {
    const m = location.hash.match(/token=([^&]+)/);
    if (m) {
      const c = cfg(); c.token = decodeURIComponent(m[1]); setCfg(c);
      if (ENV.sandbox) { /* the token is a credential, not data: also let the real config know it */ }
      history.replaceState(null, '', location.pathname + location.search);
    }
    try { const r = await fetch('api/ping', { cache: 'no-store' }); const j = await r.json(); available = !!(j && j.service === 'eme-planner'); }
    catch (e) { available = false; }
    if (!available) { setStatus('none'); return false; }
    if (!cfg().token) { setStatus('signin'); return false; }
    return true;
  }

  // Server and this device both changed: ask which wins.
  async function resolve(doc) {
    const keepLocal = root.confirm('This device and the server both have different changes.\n\nOK = keep THIS device\'s version (overwrites the server)\nCancel = load the server\'s version (discards this device\'s unsynced changes)');
    const c = cfg(); c.rev = doc.rev;
    if (keepLocal) { setCfg(c); return pushNow(); }
    localStorage.setItem(KEY, JSON.stringify(doc.data)); c.dirty = false; c.last = Date.now(); setCfg(c); setStatus('synced');
    return { changed: true };
  }

  async function pushNow() {
    let data = null; try { data = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* ignore */ }
    if (!data) return { changed: false };
    let r; try { r = await api('PUT', 'state', { ifRev: cfg().rev, data }); } catch (e) { setStatus('offline'); return { changed: false }; }
    if (r.status === 409) return resolve(r.json.current);
    if (r.status === 401) { setStatus('signin'); return { changed: false }; }
    if (!r.ok) { setStatus('error', r.json && r.json.error); return { changed: false }; }
    const c = cfg(); c.rev = r.json.rev; c.dirty = false; c.last = Date.now(); setCfg(c); setStatus('synced');
    return { changed: false };
  }

  // The server's state document, or null (after setting the status) when it cannot be had.
  async function fetchRemote() {
    let r; try { r = await api('GET', 'state'); } catch (e) { setStatus('offline'); return null; }
    if (r.status === 401) { setStatus('signin'); return null; }
    if (!r.ok) { setStatus('error'); return null; }
    return r.json;
  }
  // The server has a newer revision: take it, unless this device has unsynced work of its own that differs (then ask the user).
  function takeRemote(doc, c, local) {
    const differs = local && JSON.stringify(JSON.parse(local)) !== JSON.stringify(doc.data);
    if (local && differs && (c.dirty || c.rev === 0)) return resolve(doc);   // unsynced local work exists
    localStorage.setItem(KEY, JSON.stringify(doc.data)); c.rev = doc.rev; c.dirty = false; c.last = Date.now(); setCfg(c); setStatus('synced');
    return { changed: !local || differs };
  }
  async function pullToLocal() {
    const doc = await fetchRemote(); if (!doc) return { changed: false };
    const c = cfg(), local = localStorage.getItem(KEY);
    if (doc.rev === 0) { if (local) return pushNow(); setStatus('synced'); return { changed: false }; }
    if (doc.rev > c.rev) return takeRemote(doc, c, local);
    if (c.dirty) return pushNow();
    setStatus('synced'); return { changed: false };
  }

  async function start() { return (await init()) ? pullToLocal() : { changed: false }; }

  // Call after every local save
  function noteChange() {
    const c = cfg(); c.dirty = true; setCfg(c);
    if (!available || !c.token) return;
    setStatus('pending'); clearTimeout(timer);
    timer = setTimeout(() => pushNow().then(r => { if (r && r.changed) root.location.reload(); }), 1200);
  }

  async function signIn(token) {
    const c = cfg(); c.token = (token || '').trim(); c.rev = c.token ? c.rev : 0; setCfg(c);
    if (!c.token) { setStatus('signin'); return { changed: false }; }
    const r = await pullToLocal();
    return r;
  }

  const ready = () => available && !!cfg().token && status !== 'signin';

  const iono = () => api('GET', 'ionosphere');
  const qrz = call => api('GET', 'qrz' + (call ? '?call=' + encodeURIComponent(call) : ''));
  // Panorama photos: raw JPEG bytes (the server checks it really is a JPEG and caps the size)
  const photos = {
    async put(id, blob) {
      const r = await fetch('api/photos/' + id,
        { method: 'PUT', cache: 'no-store', headers: Object.assign({ 'Content-Type': 'image/jpeg', Authorization: 'Bearer ' + cfg().token }, ENV.sandbox ? { 'X-EME-Sandbox': '1' } : {}),
          body: blob });
      return { ok: r.ok, status: r.status };
    },
    async url(id) {                                          // an <img> cannot send the token, so fetch it and hand back an object URL
      const r = await fetch('api/photos/' + id, { headers: Object.assign({ Authorization: 'Bearer ' + cfg().token }, ENV.sandbox ? { 'X-EME-Sandbox': '1' } : {}) });
      if (!r.ok) return null;
      return URL.createObjectURL(await r.blob());
    },
    del: id => api('DELETE', 'photos/' + id),
  };
  const scans = {
    list: () => api('GET', 'scans'),
    get: id => api('GET', 'scans/' + id),
    create: o => api('POST', 'scans', o),
    del: id => api('DELETE', 'scans/' + id),
  };

  // A small status button for the page header
  function mountButton(el) {
    if (!el) return;
    const text = { none: '', signin: '☁ Sign in to backend', pending: '☁ Saving…', synced: '☁ Synced', offline: '☁ Offline — changes queued', error: '☁ Sync error', unknown: '' };
    const paint = (s, detail) => {
      el.hidden = s === 'none' || s === 'unknown'; el.textContent = text[s] || '';
      const c = cfg(); el.title = (c.last ? 'Last synced ' + new Date(c.last).toLocaleString() + '. ' : '') + (detail || '') + ' Click to sync now; shift-click to sign out.';
      el.className = 'syncbtn ' + s;
    };
    listeners.push(paint); paint(status);
    el.addEventListener('click', async e => {
      if (e.shiftKey) { if (root.confirm('Sign out of the backend on this device?')) { const c = cfg(); c.token = ''; setCfg(c); setStatus('signin'); } return; }
      if (status === 'signin') { const t = root.prompt('Backend access token (the server prints a sign-in link on first run, and keeps the token in data/token.txt):');
        if (t) { const r = await signIn(t); if (r && r.changed) root.location.reload(); } return; }
      const r = await (cfg().dirty ? pushNow() : pullToLocal()); if (r && r.changed) root.location.reload();
    });
  }

  root.Sync = { start, noteChange, pushNow, pullToLocal, signIn, ready, qrz, iono, scans, photos, mountButton, onStatus: f => listeners.push(f),
    get status() { return status; }, get available() { return available; } };
})(typeof window !== 'undefined' ? window : globalThis);
