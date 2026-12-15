const base = require('@playwright/test'), { expect } = base;
const { fixtures: coverage, flow } = require('./coverage-fixture.js');
const { publicView } = require('../../server/share.js');
// Opens a page in sandbox mode and collects console errors and uncaught exceptions so a test can assert there were none.
async function openSandbox(page, file, opts) {
  // The first-run tour would cover the page, so tests mark it as already seen (the tour spec passes { tour: true } to see it).
  if (!(opts && opts.tour)) await page.addInitScript(() => { try { for (const k of ['eme-tour-sandbox', 'eme-tour-obstructions-sandbox']) localStorage.setItem(k, JSON.stringify({ version: 1, outcome: 'skipped' })); } catch (e) { /* ignore */ } });
  const errors = []; page.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(m.text()); }); page.on('response', r => { if (r.status() === 404) errors.push('404 ' + r.url()); }); page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/' + (file || 'index.html') + '?sandbox=1' + (opts && opts.query ? '&' + opts.query : ''));
  // Let the first sync with the backend finish before the test starts typing, as a person would (a sync that lands later can replace what was just entered).
  // The button is hidden until the status is known, so wait on the status itself, then one more turn for the page's own handler (it may reload).
  await page.waitForFunction(() => !window.Sync || window.Sync.status !== 'unknown', null, { timeout: 5000 });
  // If that turn is the page reloading itself (the server had newer data), wait for the reloaded page's sync too.
  await page.evaluate(() => new Promise(r => setTimeout(r, 0))).catch(() => page.waitForFunction(() => !window.Sync || window.Sync.status !== 'unknown', null, { timeout: 5000 }));
  return errors;
}
// Opens the header menu (if it is closed) and clicks one of its items: menuAccount, menuSignOut, menuSignIn, or a page's own link such as tourBtn.
async function menuItem(page, id) {
  if (await page.locator('#menuPanel').isHidden()) await page.locator('#menuBtn').click();
  await page.locator('#' + id).click();
}
// Sets a field the way a user would (type, then leave the field so the change event fires).
async function fill(page, id, value) { await page.locator('#' + id).fill(String(value)); await page.locator('#' + id).blur(); }
async function choose(page, id, value) { await page.locator('#' + id).selectOption(String(value)); }
async function scrubTo(page, minutes) { await page.locator('#scrub').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, minutes); }
const noBadText = async page => expect(await page.locator('body').innerText()).not.toMatch(/NaN|undefined|Infinity/);
// Types a published station's figures (test/fixtures.js) into the planner's antenna fields for the band, as a user with that station would.
async function useStation(page, band) {
  const b = require('../fixtures.js').baseStation(band);
  await choose(page, 'band', band);
  for (const [id, v] of [['antGain', b.ant.gain], ['antPw', b.ant.pw], ['antTx', 0], ['antRx', 0], ['antNf', b.ant.nf], ['beam', b.ant.beam]]) await fill(page, id, v);
}

// A small but valid set of ionosphere maps (the shape server/iono.js returns: a 2x2 grid, scaled by 10, two maps half a day apart).
function fakeIonosphere() {
  const now = Date.now(), map = t => ({ t, tec: [200, 200, 200, 200], hm: [350, 350, 350, 350] });
  return { fetched: now, source: 'test', latest: now, grid: { nlon: 2, nlat: 2, lon0: -180, dlon: 180, lat0: -90, dlat: 180 }, scale: 10, maps: [map(now - 12 * 3600000), map(now)] };
}

// The hosted app's backend, FAKED: the browser's network calls are answered here, so nothing leaves the machine.
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

// The shareable sked page: the signed-in owner's link (/api/share) and what anyone holding it sees (/api/shared/<code>), built by the real server code
// (server/share.js) from sharing.owner, the saved settings of the person who shared (by default the signed-in user's own, state()).
async function fakeSharing(page, log, state) {
  const sharing = { share: null, owner: undefined };
  await page.route('**/api/share', r => {
    const q = log(r);
    if (q.method() === 'DELETE') { sharing.share = null; return json(r, { ok: true }); }
    if (q.method() === 'PUT') {
      const b = JSON.parse(q.postData()), now = new Date().toISOString();
      if (!b.bands || !b.bands.length) return json(r, { error: 'bands must be 1 to 20 different frequencies in MHz' }, 400);
      sharing.share = { code: sharing.share ? sharing.share.code : 'Hq3sKd9Vw2Lm0PzXa7BcNe', label: b.label.trim(), bands: b.bands, createdAt: now, updatedAt: now };
    }
    return json(r, { share: sharing.share });
  });
  await page.route('**/api/shared/*', r => {
    log(r);
    const code = new URL(r.request().url()).pathname.split('/').pop(), mine = !!sharing.share && sharing.share.code === code;
    const view = mine ? publicView(sharing.owner === undefined ? state().data : sharing.owner, sharing.share) : null;
    if (view) return json(r, view);
    return json(r, { error: mine ? 'This person has not saved a station yet.' : 'This link is not active. Ask the person who sent it for a new one.' }, 404);
  });
  return sharing;
}

// A hosted backend: me = answers for /auth/me in order (the last one repeats); state = what the server holds; calls = every request it saw.
async function hosted(page, { me = [{ signedIn: false, canRefresh: false }], state = { rev: 0, updatedAt: null, data: null }, qrzConfigured = false, stateFirst401 = false } = {}) {
  const calls = [], seen = { me: 0, state: 401 * 0, first401: stateFirst401 };
  const log = (route, extra) => { const r = route.request(); calls.push(Object.assign({ method: r.method(), path: new URL(r.url()).pathname, headers: r.headers(), body: r.postData() }, extra)); return r; };
  await page.route('**/api/ping', r => json(r, { ok: true, service: 'eme-planner', auth: 'session' }));
  await page.route('**/auth/me', r => { log(r); json(r, me[Math.min(seen.me++, me.length - 1)]); });
  await page.route('**/auth/refresh', r => { log(r); json(r, { ok: true, signedIn: true, email: 'amy@example.com' }); });
  await page.route('**/auth/logout', r => { log(r); json(r, { ok: true, logoutUrl: '/signed-out.html' }); });
  await page.route('**/auth/login', r => { log(r); r.fulfill({ status: 200, contentType: 'text/html', body: '<p>fake cognito</p>' }); });
  await page.route('**/signed-out.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>signed out</p>' }));
  await page.route('**/api/state', r => {
    const q = log(r);
    if (seen.first401) { seen.first401 = false; return json(r, { error: 'unauthorised' }, 401); }
    if (q.method() === 'PUT') { const b = JSON.parse(q.postData()); state = { rev: state.rev + 1, updatedAt: 'now', data: b.data }; return json(r, { rev: state.rev, updatedAt: 'now' }); }
    return json(r, state);
  });
  await page.route(/\/api\/qrz(\?.*)?$/, r => {
    log(r);
    const call = new URL(r.request().url()).searchParams.get('call');
    json(r, call ? { call, name: 'Test Operator', lat: 41.7148, lon: -72.7272, grid: 'FN31pr', geoloc: 'user' } : { configured: qrzConfigured });   // a lookup answers like QRZ does for a station with its own position
  });
  await page.route('**/api/qrz/credentials', r => { log(r); qrzConfigured = r.request().method() === 'PUT'; json(r, { ok: true, configured: qrzConfigured }); });
  await page.route('**/api/account', r => { log(r); json(r, { ok: true }); });
  // Saved scans and photos, in memory: enough for the pages that list, save, load and delete them.
  const scans = new Map(), photos = new Map();
  await page.route('**/api/scans', r => {
    const q = log(r);
    if (q.method() === 'POST') { const o = JSON.parse(q.postData() || '{}'), id = 's' + (scans.size + 1); scans.set(id, Object.assign({ id, createdAt: '2026-01-01T00:00:00Z' }, o)); return json(r, { ok: true, id }); }
    return json(r, [...scans.values()].map(s => ({ id: s.id, label: s.label, source: s.source, createdAt: s.createdAt, lat: s.lat, lon: s.lon })));
  });
  await page.route('**/api/scans/*', r => {
    const q = log(r), id = new URL(q.url()).pathname.split('/').pop();
    if (q.method() === 'DELETE') { scans.delete(id); return json(r, { ok: true }); }
    return scans.has(id) ? json(r, scans.get(id)) : json(r, { error: 'not found' }, 404);
  });
  await page.route('**/api/photos/*', r => {
    const q = log(r), id = new URL(q.url()).pathname.split('/').pop();
    if (q.method() === 'PUT') { photos.set(id, q.postDataBuffer()); return json(r, { ok: true }); }
    if (q.method() === 'DELETE') { photos.delete(id); return json(r, { ok: true }); }
    return photos.has(id) ? r.fulfill({ status: 200, contentType: 'image/jpeg', body: photos.get(id) }) : json(r, { error: 'not found' }, 404);
  });
  await page.route('**/api/sandbox', r => { log(r); json(r, { ok: true }); });
  const sharing = await fakeSharing(page, log, () => state);
  await page.route('**/api/ionosphere', r => { log(r); json(r, fakeIonosphere()); });
  // Phone sign-in by QR code: a code is made once and works once, as on the real server.
  const issued = new Map();
  await page.route('**/auth/handoff/seal', r => { log(r); json(r, { sealed: 'S'.repeat(60), expiresIn: 120 }); });
  await page.route('**/api/handoff', r => { const q = log(r); issued.set('AbCdEfGhIjKlMnOpQrStUv', JSON.parse(q.postData()).sealed); json(r, { code: 'AbCdEfGhIjKlMnOpQrStUv', expiresIn: 120 }); });
  await page.route('**/api/handoff/take', r => { const code = JSON.parse(log(r).postData()).code, sealed = issued.get(code); issued.delete(code); if (sealed) json(r, { sealed }); else json(r, { error: 'This QR code has run out or was already used. Show a new one.' }, 404); });
  await page.route('**/auth/handoff/redeem', r => { log(r); json(r, { ok: true, signedIn: true, email: 'amy@example.com' }); });
  return { calls, scans, photos, sharing, setState: s => { state = s; }, issue: (code, sealed) => issued.set(code, sealed), count: (method, path) => calls.filter(c => c.method === method && c.path === path).length };
}

// Every feature test runs in up to three ways, one Playwright project each (playwright.config.js):
//   local      the local server, no sign-in (how the app runs on your own machine)
//   guest      the hosted app, not signed in: everything stays in this browser
//   signed-in  the hosted app, signed in: saved to the (fake) account
// Import `test` from here, not from @playwright/test. A test that only makes sense in one way says so with test.skip(mode !== 'local').
const test = base.test.extend(Object.assign({}, coverage, {
  mode: ['local', { option: true }],
  backend: [async ({ page, mode }, use) => {
    const backend = /^(local|live-)/.test(mode) ? null : await hosted(page, mode === 'signed-in' ? { me: [{ signedIn: true, email: 'amy@example.com' }] } : {});
    await use(backend);
  }, { auto: true }],
}));
module.exports = { test, flow, expect, hosted, openSandbox, menuItem, fill, choose, scrubTo, noBadText, useStation };
