/* Sked page script (sked.html, opened from a shared link): loads the shared station, takes the visitor's own station from their saved planner settings
 * (signed in) or from the form (not signed in), and shows the windows worked out by js/skedshare.js. All calculation happens in this browser: nothing
 * the visitor types is sent anywhere. */
(function () {
  'use strict';
  const SS = window.SkedShare, SV = window.SkedView, Modes = window.WsjtModes;
  const $ = id => document.getElementById(id), ENV = window.EME_ENV || { key: k => k }, KEY = ENV.key('eme-planner-v1'), YOU = ENV.key('eme-sked-you');
  const FIELD_IDS = { loc: 'gLoc', minEl: 'gMinEl', gain: 'gGain', pw: 'gPw', txLoss: 'gTxLoss', rxLoss: 'gRxLoss', nf: 'gNf', beam: 'gBeam' };
  const json = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } };
  let view = null, saved = null, timer = null, shown = null;

  const readForm = () => Object.fromEntries(Object.entries(FIELD_IDS).map(([k, id]) => [k, $(id).value]));
  const writeForm = v => { for (const [k, id] of Object.entries(FIELD_IDS)) $(id).value = v[k] === undefined ? '' : v[k]; };
  const fail = text => { $('skStatus').textContent = text; $('skStatus').className = 'hint err'; $('skMain').hidden = true; };

  // The visitor's station at this band: their saved one, or what the form says ({ S } or { error }).
  function you(freq) {
    const S = saved ? SS.savedState(saved, freq) : null;
    return S ? { S } : SS.guestState(readForm(), freq);
  }
  function compute() {
    const freq = +$('skBand').value, y = you(freq), tz = $('skTz').value;
    $('skYouErr').textContent = y.error || '';
    if (saved && y.S) $('skYouSaved').textContent = SV.savedText(y.S, freq);
    if (y.error) { $('skRes').innerHTML = ''; shown = null; return; }
    const o = { start: Math.floor(Date.now() / 300000) * 300000, days: +$('skDays').value, mode: $('skMode').value };
    const res = SS.find({ S: y.S }, { S: SS.ownerState(view, freq) }, o), name = SV.nameOf(view);
    shown = { res, o: { name, freq, days: o.days, start: o.start, tz, mode: o.mode } };
    $('skRes').innerHTML = SV.resultsHtml(res, shown.o); $('skCopyMsg').textContent = '';
  }
  // The sums take a moment: say so first, then do them.
  function later() {
    $('skRes').innerHTML = '<p class="hint">Working out the windows…</p>'; clearTimeout(timer);
    timer = setTimeout(compute, 60);
  }
  function remember() { try { localStorage.setItem(YOU, JSON.stringify(readForm())); } catch (e) { /* ignore */ } }
  async function copy() {
    if (!shown) return;
    try { await navigator.clipboard.writeText(SV.summaryText(shown.res, shown.o)); $('skCopyMsg').textContent = 'Copied.'; } catch (e) { $('skCopyMsg').textContent = 'Could not copy.'; }
  }
  const options = (id, list) => { $(id).innerHTML = list.map(([v, t]) => '<option value="' + v + '">' + t + '</option>').join(''); };

  function draw() {
    $('skMain').hidden = false; $('skStatus').textContent = ''; $('skStatus').className = 'hint';
    $('skWho').textContent = SV.whoText(view); $('skWhoHint').textContent = SV.whoHint(view);
    const own = json(KEY), band = view.bands.includes(own && own.freq) ? own.freq : view.bands[0];
    options('skBand', view.bands.map(f => [f, SV.bandName(f)])); $('skBand').value = band;
    options('skMode', Modes.MODES.filter(m => m.id !== 'custom').map(m => [m.id, m.name])); $('skMode').value = 'jt65a';
    options('skDays', SS.DAYS.map(d => [d, d + ' days'])); $('skDays').value = 14;
    saved = window.Sync.ready() && SS.savedState(own, band) ? own : null;
    $('skYouSaved').hidden = !saved; $('skYouForm').hidden = !!saved;
    if (!saved) { writeForm(Object.assign(SS.formFromSaved(own, band), json(YOU) || {})); $('skFormHint').textContent = SV.FORM_HINT; }
    compute();
  }
  async function init() {
    const code = new URLSearchParams(location.search).get('c') || '';
    const synced = window.Sync.start().then(x => { if (x && x.changed) location.reload(); });
    if (!code) { await synced; fail(SV.NO_LINK); return; }
    const [r] = await Promise.all([fetch('api/shared/' + encodeURIComponent(code), { cache: 'no-store' }).catch(() => null), synced]);
    if (!r) { fail('Could not reach the server. Check your connection and try again.'); return; }
    const body = await r.json().catch(() => null);
    if (!r.ok || !body) { fail((body && body.error) || 'This link did not work (HTTP ' + r.status + ').'); return; }
    view = body; draw();
  }
  for (const id of Object.values(FIELD_IDS)) $(id).addEventListener('change', () => { remember(); later(); });
  for (const id of ['skBand', 'skMode', 'skDays', 'skTz']) $(id).addEventListener('change', later);
  $('skCopy').addEventListener('click', copy);
  window.Sync.mountButton($('menuBtn'));
  init();
})();
