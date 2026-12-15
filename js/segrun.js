/* Page side of the camera AI: downloads the network and its runtime (once, from this site), checks the model, starts js/segworker.js and passes it
 * camera frames one at a time. All the decisions and wording are in js/segtype.js; the votes it returns go to Scanner.addVotes. Nothing leaves the device. */
(function (root) {
  'use strict';
  const G = root.SegType;

  // Reads a whole file with progress; returns its bytes.
  async function fetchBytes(url, onBytes) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url + ' ' + r.status);
    const reader = r.body.getReader(), parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); size += value.length; onBytes(value.length);
    }
    const out = new Uint8Array(size); let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out.buffer;
  }

  // handlers: { change(state), votes(geometry, counts) }. Returns { state, start, submit }.
  function create(handlers) {
    const state = { enabled: true, phase: 'idle', pct: 0, error: '', ms: 0 };
    const pending = new Map();
    let worker = null, busy = false, id = 0;
    const set = patch => { Object.assign(state, patch); handlers.change(state); };

    function onMessage(e) {
      const m = e.data;
      if (m.type === 'ready') set({ phase: 'ready' });
      else if (m.type === 'votes') {
        busy = false; const geom = pending.get(m.id); pending.delete(m.id);
        state.ms = state.ms ? Math.round(state.ms * 0.8 + m.ms * 0.2) : m.ms;
        if (geom && state.enabled) handlers.votes(geom, m.counts);
        handlers.change(state);
      } else if (m.type === 'error') { busy = false; set({ phase: 'error', error: m.message }); }
    }
    async function start() {
      if (state.phase !== 'idle' && state.phase !== 'error') return;
      try {
        let got = 0; const total = G.MODEL.bytes + G.RUNTIME.bytes;
        set({ phase: 'loading', pct: 0, error: '' });
        const onBytes = n => { got += n; set({ pct: Math.min(99, got / total * 100) }); };
        const [model] = await Promise.all([fetchBytes(G.MODEL.file, onBytes), fetchBytes(G.RUNTIME.file, onBytes)]);       // the runtime is fetched to warm the browser's cache
        const sha = G.hex(await crypto.subtle.digest('SHA-256', model));
        if (!G.modelOk(model.byteLength, sha)) throw new Error('the model file did not match what was expected');
        set({ phase: 'starting', pct: 100 });
        worker = new Worker('js/segworker.js'); worker.onmessage = onMessage;
        worker.onerror = ev => set({ phase: 'error', error: ev.message || 'the worker failed' });
        worker.postMessage({ type: 'init', model, threads: navigator.hardwareConcurrency }, [model]);
      } catch (err) { set({ phase: 'error', error: String((err && err.message) || err) }); }
    }
    // Sends one frame if the network is ready and idle; geometry (heights, pose) is held until the votes come back. Returns whether it was taken.
    function submit(f, geometry) {
      if (!state.enabled || state.phase !== 'ready' || busy) return false;
      busy = true; id++; pending.set(id, geometry);
      const data = f.data.slice();
      worker.postMessage({ type: 'frame', id, data, W: f.W, H: f.H }, [data.buffer]);
      return true;
    }
    function enable(on) { state.enabled = on; handlers.change(state); if (on) start(); }
    return { state, start, submit, enable };
  }
  // Wires the controller to the scanner page: the "Camera AI" tick box (remembered), the status line, and the votes into the scanner.
  // o = { box, info, key (storage key), scanner }. Starts downloading at once unless you turned it off.
  function mount(o) {
    const paint = s => { o.info.textContent = G.statusText({ enabled: s.enabled, phase: s.phase, pct: s.pct, error: s.error, ms: s.ms }); };
    const ctl = create({ change: paint, votes: (geom, counts) => o.scanner.addVotes(Object.assign({}, geom, { sv: counts })) });
    let saved = null; try { saved = localStorage.getItem(o.key); } catch (e) { /* private mode */ }
    o.box.checked = saved !== 'off'; ctl.state.enabled = o.box.checked;
    o.box.addEventListener('change', () => { try { localStorage.setItem(o.key, o.box.checked ? 'on' : 'off'); } catch (e) { /* ignore */ } ctl.enable(o.box.checked); });
    paint(ctl.state);
    if (ctl.state.enabled) ctl.start();
    return ctl;
  }
  root.SegRun = { create, mount };
})(globalThis);
