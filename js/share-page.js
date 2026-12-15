/* Share page script (share.html): the signed-in owner makes, updates and stops the link to their sked page. Reads the fields, calls the backend through Sync.share,
 * and draws what the wording in js/skedview.js says. What the link shows is decided on the server (server/share.js). */
(function () {
  'use strict';
  const SV = window.SkedView, OT = SV.OWNER, ENV = window.EME_ENV || { key: k => k }, KEY = ENV.key('eme-planner-v1');
  const $ = id => document.getElementById(id);
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  let share = null;

  function say(text, bad) { const el = $('shMsg'); el.textContent = text; el.className = 'hint' + (bad ? ' err' : ''); }
  function drawBands() {
    $('shBands').innerHTML = SV.bandChoices(read(), share).map(b => '<label class="chk"><input type="checkbox" data-f="' + b.f + '"' + (b.checked ? ' checked' : '') + '> ' + b.label +
      (b.hasAnt ? '' : ' <span class="dim">(no antenna figures)</span>') + '</label>').join('');
  }
  function draw() {
    const url = share ? SV.linkUrl(location.href, share.code) : '';
    $('shLink').value = url; $('shOpen').href = url || '#'; $('shQuick').hidden = !share; $('shQuickLink').href = share ? SV.quickUrl(location.href, share.code) : '#';
    $('shLinkRow').hidden = !share; $('shStop').hidden = !share; $('shSave').textContent = share ? 'Update link' : 'Create link';
    if (share) $('shLabel').value = share.label;
    drawBands();
  }
  async function save() {
    const bands = [...$('shBands').querySelectorAll('input:checked')].map(i => +i.dataset.f);
    if (!bands.length) { say(OT.needBand, true); return; }
    const r = await window.Sync.share.put({ label: $('shLabel').value, bands });
    if (!r.ok) { say((r.json && r.json.error) || 'Could not save the link (HTTP ' + r.status + ').', true); return; }
    share = r.json.share; draw(); say(OT.saved);
  }
  async function stop() {
    if (!window.confirm(OT.stopAsk)) return;
    const r = await window.Sync.share.del();
    if (!r.ok) { say((r.json && r.json.error) || 'Could not stop sharing (HTTP ' + r.status + ').', true); return; }
    share = null; draw(); say(OT.stopped);
  }
  async function copy() {
    try { await navigator.clipboard.writeText($('shLink').value); say(OT.copied); } catch (e) { $('shLink').select(); say(OT.copyFailed, true); }
  }
  async function init() {
    const r = await window.Sync.start();
    if (r && r.changed) { location.reload(); return; }
    if (!window.Sync.ready()) { $('shNeedSignin').hidden = false; $('shNeedSignin').textContent = OT.needSignIn; return; }
    $('shForm').hidden = false; $('shShows').textContent = OT.shows;
    const got = await window.Sync.share.get();
    share = got.ok && got.json ? got.json.share : null;
    draw();
    if (!read() || !Number.isFinite(read().lat)) say(OT.noStation, true);
  }
  $('shSave').addEventListener('click', save);
  $('shStop').addEventListener('click', stop);
  $('shCopy').addEventListener('click', copy);
  window.Sync.mountButton($('menuBtn'));
  init();
})();
