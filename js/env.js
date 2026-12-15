/* Sandbox switch. Open any page with ?sandbox=1 and the app uses completely separate storage:
 *   - different localStorage keys (your real planner state, sync settings and FOV are never read or written)
 *   - the backend is told to use its separate data/sandbox/ dataset (header X-EME-Sandbox: 1)
 * ?sandbox=0 returns to your real data. The mode sticks for the browser tab (sessionStorage) so links keep it.
 * A red banner is shown the whole time so it is obvious which data you are looking at. */
(function (root) {
  'use strict';
  let on = false;
  try {
    const q = new URLSearchParams(root.location.search).get('sandbox');
    if (q === '1') root.sessionStorage.setItem('eme-sandbox', '1');
    else if (q === '0') root.sessionStorage.removeItem('eme-sandbox');
    on = root.sessionStorage.getItem('eme-sandbox') === '1';
  } catch (e) { on = false; }
  const suffix = on ? '-sandbox' : '';
  const env = { sandbox: on, key: name => name + suffix };
  // Anonymous usage count (js/analytics.js decides whether it may be sent; the server keeps only the event name and a daily hash). Never throws, never waits.
  env.track = name => {
    try {
      const A = root.Analytics, nav = root.navigator;
      if (!A || !A.shouldTrack({ sandbox: on, hostname: root.location.hostname, dnt: nav.doNotTrack || root.doNotTrack, webdriver: !!nav.webdriver })) return;
      root.fetch('api/event', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-EME-Request': '1' }, body: JSON.stringify({ name }) }).catch(() => {});
    } catch (e) { /* counting must never break the page */ }
  };
  root.EME_ENV = env;
  if (on && root.document) {
    const draw = () => {
      if (root.document.getElementById('sandboxBar')) return;
      const bar = root.document.createElement('div');
      bar.id = 'sandboxBar';
      bar.style.cssText = 'position:sticky;top:0;z-index:9999;background:#8a1c1c;color:#fff;padding:6px 12px;font:600 13px system-ui,sans-serif;display:flex;gap:12px;align-items:center;flex-wrap:wrap';
      bar.innerHTML = '<span>🧪 SANDBOX — test data only. Your real sites and scans are not touched.</span>' +
        '<button id="sbReset" style="font:inherit;padding:2px 8px">Reset sandbox</button>' +
        '<a href="?sandbox=0" style="color:#fff">Exit to real data</a>';
      root.document.body.insertBefore(bar, root.document.body.firstChild);
      root.document.getElementById('sbReset').addEventListener('click', async () => {
        if (!root.confirm('Wipe all sandbox data (this browser and the server sandbox)? Your real data is not affected.')) return;
        try {
          const real = JSON.parse(root.localStorage.getItem('eme-sync') || '{}'), sb = JSON.parse(root.localStorage.getItem('eme-sync-sandbox') || '{}');
          const token = sb.token || real.token || '';
          if (root.Sync && root.Sync.mode === 'session') await root.Sync.sandboxReset();       // hosted: your own sandbox, through your sign-in
          else if (token) await root.fetch('api/sandbox', { method: 'DELETE', headers: { Authorization: 'Bearer ' + token, 'X-EME-Sandbox': '1' } });
        } catch (e) { /* offline is fine */ }
        ['eme-planner-v1', 'eme-sync', 'eme-scan-fov'].forEach(k => root.localStorage.removeItem(k + '-sandbox'));
        root.location.reload();
      });
    };
    if (root.document.body) draw(); else root.document.addEventListener('DOMContentLoaded', draw);
  }
  env.track('page_view');
})(window);
