/* Client sync with the EME Planner backend. Works offline: localStorage stays the working copy, the server is the durable, shared copy.
 * Three kinds of backend (see js/authflow.js, which makes every decision; this file reads the page and the network and draws what it says):
 *   none:    static hosting, everything is a no-op.   token: the local server, one shared access token.
 *   session: the hosted app. Sign in with cookies (/auth/login); until then you are a guest and everything stays in this browser. */
(function (root) {
  'use strict';
  const AF = root.AuthFlow, ENV = root.EME_ENV || { sandbox: false, key: k => k };
  const KEY = ENV.key('eme-planner-v1'), CFG = ENV.key('eme-sync'), WAS = ENV.key('eme-was-signed-in'),   // WAS: this browser holds a signed-in person's copy
  // The callsign is kept apart from the planner's settings (so no page can save an older copy over it) and travels with them to and from the server.
  calls = (() => {
    const CALL = ENV.key('eme-callsign'), get = () => localStorage.getItem(CALL) || '';
    const strip = data => { const d = Object.assign({}, data); delete d.callsign; return d; };
    return { get, strip, clear: () => localStorage.removeItem(CALL),
      set: v => (v ? localStorage.setItem(CALL, v) : localStorage.removeItem(CALL)),
      // what to send to the server: the settings with the callsign added, or null when there is neither
      outgoing(data) { return data || get() ? Object.assign({}, data, get() ? { callsign: get() } : {}) : null; },
      // keep what the server sent: the settings as the planner's copy, the callsign in its own place
      keep(data) { localStorage.setItem(KEY, JSON.stringify(strip(data))); this.set(data && data.callsign); } };
  })();
  const { cfg, setCfg } = (() => {
    const defCfg = () => ({ token: '', rev: 0, dirty: false, last: null });
    // in sandbox mode the sign-in token may be borrowed from the real config (read only); everything else is separate
    const realToken = () => { try { return JSON.parse(localStorage.getItem('eme-sync') || '{}').token || ''; } catch (e) { return ''; } };
    return { cfg() {
      let c; try { c = Object.assign(defCfg(), JSON.parse(localStorage.getItem(CFG) || '{}')); } catch (e) { c = defCfg(); }
      if (ENV.sandbox && !c.token) c.token = realToken();
      return c;
    }, setCfg: c => localStorage.setItem(CFG, JSON.stringify(c)) };
  })();
  let mode = 'none', session = null, available = false, status = 'unknown', timer = null, listeners = [];
  const setStatus = (s, detail) => { status = s; listeners.forEach(f => f(s, detail)); };
  const signedIn = () => (mode === 'session' ? !!(session && session.signedIn) : !!cfg().token);
  const headers = () => AF.requestHeaders({ mode, token: cfg().token, sandbox: ENV.sandbox });

  // Every request to api/: our headers (cookies go by themselves), and one silent renewal of the session when the 15-minute access cookie has run out.
  const send = (path, init) => fetch('api/' + path, Object.assign({ cache: 'no-store' }, init, { headers: Object.assign({}, init.headers, headers()) }));
  const renew = () => fetch('auth/refresh', { method: 'POST', cache: 'no-store', headers: headers() }).then(r => r.ok, () => false);
  async function authed(path, init) {
    const r = await send(path, init);
    return AF.shouldRefresh({ mode, status: r.status, tried: false }) && await renew() ? send(path, init) : r;
  }
  async function api(method, path, body) {
    const r = await authed(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    let json = null; try { json = await r.json(); } catch (e) { /* none */ }
    return { status: r.status, ok: r.ok, json };
  }

  const getMe = () => fetch('auth/me', { cache: 'no-store', headers: headers() }).then(r => r.json(), () => null);

  // Phone sign-in by QR code (the hosted app). create(): this signed-in browser seals its sign-in (auth/handoff/seal) and the server keeps it under a short code.
  // redeem(code): on the phone, trade the code for the sealed sign-in (api/handoff/take), then for this phone's own session cookies (auth/handoff/redeem).
  const handoff = (() => {
    const authPost = (path, body) => fetch('auth/' + path, { method: 'POST', cache: 'no-store', headers: Object.assign({ 'Content-Type': 'application/json' }, headers()), body: JSON.stringify(body || {}) })
      .then(async r => ({ status: r.status, ok: r.ok, json: await r.json().catch(() => null) }), () => ({ status: 0, ok: false, json: null }));
    return {
      async create() {
        let s = await authPost('handoff/seal');
        if (AF.shouldRefresh({ mode, status: s.status, tried: false }) && await renew()) s = await authPost('handoff/seal');
        return s.ok && s.json ? api('POST', 'handoff', { sealed: s.json.sealed }) : s;
      },
      async redeem(code) {
        const t = await api('POST', 'handoff/take', { code });
        return t.ok && t.json ? authPost('handoff/redeem', { sealed: t.json.sealed }) : t;
      },
      token: () => cfg().token,
    };
  })();
  async function loadSession() {
    let me = await getMe();
    if (AF.meAction(me) === 'refresh' && await renew()) me = await getMe();
    return me;
  }
  // Access was refused. In the hosted app that means the session ended (it ran out and could not be renewed): remove the signed-in copy and come back as
  // a guest with a message saying why. With the local server's token it only means the token is wrong.
  function lostAccess() {
    if (mode !== 'session') { setStatus(AF.statusOn401(mode)); return; }
    localStorage.removeItem(KEY); localStorage.removeItem(CFG); localStorage.removeItem(WAS); calls.clear();
    history.replaceState(null, '', root.location.pathname + root.location.search + '#signin=ended'); root.location.reload();
  }
  async function init() {
    const m = location.hash.match(/token=([^&]+)/);
    if (m) { const c = cfg(); c.token = decodeURIComponent(m[1]); setCfg(c); history.replaceState(null, '', location.pathname + location.search); }
    let ping = null; try { ping = await (await fetch('api/ping', { cache: 'no-store' })).json(); } catch (e) { ping = null; }
    mode = AF.modeFromPing(ping); available = mode !== 'none';
    if (mode === 'session') session = await loadSession();
    if (mode === 'session' && AF.sessionEnded({ mode, wasSignedIn: localStorage.getItem(WAS), signedInNow: signedIn() })) { lostAccess(); return false; }
    if (mode === 'session' && signedIn()) localStorage.setItem(WAS, '1');
    const st = AF.startState({ mode, token: cfg().token, me: session });
    if (st.status) setStatus(st.status);
    return st.sync;
  }

  // Server and this device both changed: ask which wins.
  async function resolve(doc) {
    const keepLocal = root.confirm('This device and the server both have different changes.\n\nOK = keep THIS device\'s version (overwrites the server)\nCancel = load the server\'s version (discards this device\'s unsynced changes)');
    const c = cfg(); c.rev = doc.rev;
    if (keepLocal) { setCfg(c); return pushNow(); }
    calls.keep(doc.data); c.dirty = false; c.last = Date.now(); setCfg(c); setStatus('synced');
    return { changed: true };
  }

  async function pushNow() {
    let data = null; try { data = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* ignore */ }
    const out = calls.outgoing(data); if (!out) return { changed: false };
    let r; try { r = await api('PUT', 'state', { ifRev: cfg().rev, data: out }); } catch (e) { setStatus('offline'); return { changed: false }; }
    if (r.status === 409) return resolve(r.json.current);
    if (r.status === 401) { lostAccess(); return { changed: false }; }
    if (!r.ok) { setStatus('error', r.json && r.json.error); return { changed: false }; }
    const c = cfg(); c.rev = r.json.rev; c.dirty = false; c.last = Date.now(); setCfg(c); setStatus('synced');
    return { changed: false };
  }

  // The server's state document, or null (after setting the status) when it cannot be had.
  async function fetchRemote() {
    let r; try { r = await api('GET', 'state'); } catch (e) { setStatus('offline'); return null; }
    if (r.status === 401) { lostAccess(); return null; }
    if (!r.ok) { setStatus('error'); return null; }
    return r.json;
  }
  const sameJson = (a, b) => { try { return JSON.stringify(JSON.parse(a)) === JSON.stringify(b); } catch (e) { return false; } };
  async function pullToLocal() {
    const doc = await fetchRemote(); if (!doc) return { changed: false };
    const c = cfg(), local = localStorage.getItem(KEY);
    const plan = AF.pullPlan({ remoteRev: doc.rev, localRev: c.rev, dirty: c.dirty, hasLocal: !!local, differs: !!local && !sameJson(local, calls.strip(doc.data)) });
    if (plan.action === 'push') return pushNow();
    if (plan.action === 'resolve') return resolve(doc);
    if (plan.action === 'take') { calls.keep(doc.data); c.rev = doc.rev; c.dirty = false; c.last = Date.now(); setCfg(c); }
    setStatus('synced'); return { changed: plan.changed };
  }

  async function start() { return (await init()) ? pullToLocal() : { changed: false }; }

  // Call after every local save
  function noteChange() {
    const c = cfg(); c.dirty = true; setCfg(c);
    if (!available || !signedIn()) return;
    setStatus('pending'); clearTimeout(timer);
    timer = setTimeout(() => pushNow().then(r => { if (r && r.changed) root.location.reload(); }), 1200);
  }

  async function signIn(token) {
    const c = cfg(); c.token = (token || '').trim(); c.rev = c.token ? c.rev : 0; setCfg(c);
    if (!c.token) { setStatus('signin'); return { changed: false }; }
    return pullToLocal();
  }

  const ready = () => available && signedIn() && status !== 'signin' && status !== 'guest';

  // Panorama photos: raw JPEG bytes (the server checks it really is a JPEG and caps the size)
  const photos = {
    put: async (id, blob) => { const r = await authed('photos/' + id, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob }); return { ok: r.ok, status: r.status }; },
    async url(id) {                                          // an <img> cannot send the token, so fetch it and hand back an object URL
      const r = await authed('photos/' + id, { method: 'GET', headers: {} });
      return r.ok ? URL.createObjectURL(await r.blob()) : null;
    },
    del: id => api('DELETE', 'photos/' + id),
  };
  const scans = {
    list: () => api('GET', 'scans'),
    get: id => api('GET', 'scans/' + id),
    create: o => api('POST', 'scans', o),
    del: id => api('DELETE', 'scans/' + id),
  };

  /* ---------- the page: button, guest banner, account panel ---------- */
  const ui = (() => {
    const doc = () => root.document;
    function make(tag, props, kids) { const e = doc().createElement(tag); Object.assign(e, props); (kids || []).forEach(k => e.appendChild(k)); return e; }
    const button = (id, text) => make('button', { id, type: 'button', textContent: text });

    function mountBanner() {
      const note = AF.signinMessage(root.location.hash), hidden = root.sessionStorage.getItem('eme-guest-hidden') === '1';
      if (note) history.replaceState(null, '', root.location.pathname + root.location.search);
      if (doc().getElementById('guestBar') || (hidden && !note)) return;
      const bar = make('div', { id: 'guestBar', className: 'guestbar' }, [make('span', { textContent: note || AF.TEXT.guestBanner }), make('a', { href: 'auth/login', textContent: AF.TEXT.guestLink }), button('guestHide', AF.TEXT.guestDismiss)]);
      bar.querySelector('#guestHide').addEventListener('click', () => { root.sessionStorage.setItem('eme-guest-hidden', '1'); bar.remove(); });
      doc().body.insertBefore(bar, doc().body.firstChild);
    }

    // Signing out always removes this browser's copy: an account's data lives on the server, and a leftover copy would look like a guest's work.
    async function logoutTo() {
      const r = await fetch('auth/logout', { method: 'POST', cache: 'no-store', headers: headers() });
      const j = await r.json();
      localStorage.removeItem(KEY); localStorage.removeItem(CFG); localStorage.removeItem(WAS); calls.clear();
      root.location.assign(j.logoutUrl || './');
    }
    async function deleteAccount(say) {
      if (!root.confirm(AF.TEXT.deletePrompt)) return;
      let r; try { r = await api('DELETE', 'account'); } catch (e) { r = null; }
      if (r && r.ok) await logoutTo(); else say(AF.TEXT.deleteFailed);
    }
    async function saveQrz(say, refreshStatus) {
      const u = doc().getElementById('acctQrzUser').value, p = doc().getElementById('acctQrzPass').value, bad = AF.qrzFormError(u, p);
      if (bad) { say(bad); return; }
      const r = await api('PUT', 'qrz/credentials', { username: u.trim(), password: p });
      say(r.ok ? AF.TEXT.qrzSaved : AF.failureText(r, 'Could not save'));
      doc().getElementById('acctQrzPass').value = ''; refreshStatus();
    }
    async function removeQrz(say, refreshStatus) {
      const r = await api('DELETE', 'qrz/credentials');
      say(r.ok ? AF.TEXT.qrzRemoved : AF.failureText(r, 'Could not remove')); refreshStatus();
    }

    async function saveCallsign(say) {
      const raw = doc().getElementById('acctCall').value, bad = AF.callsignError(raw);
      if (bad) { say(bad); return; }
      calls.set(AF.normCallsign(raw));
      const c = cfg(); c.dirty = true; setCfg(c);
      setStatus(status); say(AF.TEXT.callsignSaved);   // repaints the menu button with the callsign
      if (available && signedIn()) await pushNow().catch(() => null);
    }

    function openAccount() {
      if (doc().getElementById('accountPanel')) return;
      const view = AF.accountView({ mode, email: session && session.email });
      const input = (id, type, ph, value) => make('input', { id, type, placeholder: ph, value: value || '', autocomplete: type === 'password' ? 'new-password' : 'off' });
      const qrzPart = !view.qrz ? [] : [make('h3', { textContent: 'QRZ callsign lookup' }), make('p', { id: 'acctQrz' }), input('acctQrzUser', 'text', 'QRZ username (usually your callsign)', calls.get()),
        input('acctQrzPass', 'password', 'QRZ password'), make('div', {}, [button('acctQrzSave', 'Save login'), button('acctQrzRemove', 'Remove login')])];
      const panel = make('div', { id: 'accountPanel', className: 'acctpanel' }, [
        make('h2', { textContent: 'Account' }), make('p', { id: 'acctWho', textContent: view.who }), make('p', { id: 'acctStatus' }),
        make('h3', { textContent: 'My callsign' }), input('acctCall', 'text', 'e.g. G4ABC', calls.get()), make('div', {}, [button('acctCallSave', 'Save callsign')]),
        ...qrzPart, make('p', { id: 'acctMsg', className: 'acctmsg' }),
        make('div', {}, [button('acctSync', 'Sync now')].concat(view.remove ? [button('acctDelete', 'Delete my account…')] : [], [button('acctClose', 'Close')]))]);
      doc().body.appendChild(panel);
      wireAccount(panel, view);
    }
    function wireAccount(panel, view) {
      const on = (id, fn) => panel.querySelector('#' + id).addEventListener('click', fn);
      const say = t => { panel.querySelector('#acctMsg').textContent = t; };
      const showStatus = s => { panel.querySelector('#acctStatus').textContent = AF.menuTitle(s, { lastText: cfg().last ? new Date(cfg().last).toLocaleString() : '' }); };
      showStatus(status); listeners.push(showStatus);
      const refreshStatus = async () => { const r = await api('GET', 'qrz'); panel.querySelector('#acctQrz').textContent = r.ok && r.json ? AF.qrzStatusText(r.json.configured) : ''; };
      if (view.qrz) { refreshStatus(); on('acctQrzSave', () => saveQrz(say, refreshStatus)); on('acctQrzRemove', () => removeQrz(say, refreshStatus)); on('acctDelete', () => deleteAccount(say)); }
      on('acctCallSave', () => saveCallsign(say));
      on('acctSync', async () => { const r = await (cfg().dirty ? pushNow() : pullToLocal()); if (r && r.changed) root.location.reload(); });
      on('acctClose', () => { listeners.splice(listeners.indexOf(showStatus), 1); panel.remove(); });
    }

    // The menu in the page header: the page's own links, then what depends on who is signed in (Account and Sign out, or Sign in).
    const reload = r => { if (r && r.changed) root.location.reload(); };
    async function signInToken() {
      const t = root.prompt('Backend access token (the server prints a sign-in link on first run, and keeps the token in data/token.txt):');
      if (t) reload(await signIn(t));
    }
    function signOutToken() { if (root.confirm('Sign out of the backend on this device?')) { const c = cfg(); c.token = ''; setCfg(c); setStatus('signin'); } }
    const MENU_ACTIONS = { menuAccount: () => openAccount(), menuSignOut: () => (mode === 'session' ? logoutTo() : signOutToken()),
      menuSignIn: () => (mode === 'session' ? root.location.assign('auth/login') : signInToken()) };
    function mountButton(el) {
      const panel = doc().getElementById('menuPanel');
      if (!el || !panel) return;
      const added = [];
      const close = () => { panel.hidden = true; el.setAttribute('aria-expanded', 'false'); };
      const paint = (s, detail) => {
        el.dataset.sync = s; el.title = AF.menuTitle(s, { lastText: cfg().last ? new Date(cfg().last).toLocaleString() : '', detail }); el.textContent = AF.menuLabel(calls.get());
        if (s === 'guest') mountBanner();
        added.splice(0).forEach(n => n.remove());
        AF.menuItems({ mode, status: s }).forEach(it => { const b = button(it.id, it.text); b.setAttribute('role', 'menuitem'); b.addEventListener('click', () => MENU_ACTIONS[it.id]()); panel.appendChild(b); added.push(b); });
        el.hidden = panel.children.length === 0;
        if (el.hidden) close();
      };
      listeners.push(paint); paint(status);
      el.addEventListener('click', () => { panel.hidden = !panel.hidden; el.setAttribute('aria-expanded', String(!panel.hidden)); });
      panel.addEventListener('click', e => { if (e.target.closest('a, button')) close(); });
      doc().addEventListener('click', e => { if (!panel.contains(e.target) && e.target !== el) close(); });
      doc().addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    }
    return { mountButton };
  })();

  root.Sync = { start, noteChange, pushNow, pullToLocal, signIn, ready, scans, photos, handoff,
    // The shareable sked page (one per account): { share } from get(); put({ label, bands }) makes or updates it; del() stops sharing.
    share: { get: () => api('GET', 'share'), put: body => api('PUT', 'share', body), del: () => api('DELETE', 'share') },
    qrz: call => api('GET', 'qrz' + (call ? '?call=' + encodeURIComponent(call) : '')), iono: () => api('GET', 'ionosphere'), mountButton: ui.mountButton, onStatus: f => listeners.push(f),
    sandboxReset: () => api('DELETE', 'sandbox'),
    get mode() { return mode; }, get status() { return status; }, get available() { return available; } };
})(typeof window !== 'undefined' ? window : globalThis);
