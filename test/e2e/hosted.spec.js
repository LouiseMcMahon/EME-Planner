// The hosted app's two ways of being used, against a FAKE hosted backend (the browser's network calls are answered by the test, so nothing leaves the machine):
// as a guest (everything stays in this browser) and signed in (saved to the account). Always in sandbox mode, like the other E2E tests.
const { test, expect } = require('@playwright/test');
const { openSandbox, useStation } = require('./helpers.js');
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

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
  await page.route('**/api/qrz', r => { log(r); json(r, { configured: qrzConfigured }); });
  await page.route('**/api/qrz/credentials', r => { log(r); qrzConfigured = r.request().method() === 'PUT'; json(r, { ok: true, configured: qrzConfigured }); });
  await page.route('**/api/account', r => { log(r); json(r, { ok: true }); });
  await page.route('**/api/ionosphere', r => { log(r); json(r, { maps: [] }); });
  return { calls, count: (method, path) => calls.filter(c => c.method === method && c.path === path).length };
}
const SANDBOX_STATE = 'eme-planner-v1-sandbox';

test('guest: the whole planner works, nothing is sent to the server, and a banner says it is not saved', async ({ page }) => {
  const backend = await hosted(page);
  const errors = await openSandbox(page);
  await expect(page.locator('#guestBar')).toContainText('Not saved to an account');
  await expect(page.locator('#guestBar a')).toHaveText('Sign in or create an account');
  await expect(page.locator('#syncBtn')).toHaveText('☁ Not saved: sign in');
  await page.locator('#lat').fill('51.5'); await page.locator('#lat').blur();
  await page.waitForTimeout(1800);
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k)).lat, SANDBOX_STATE)).toBe(51.5);
  expect(backend.calls.filter(c => /\/api\/(state|scans|photos)/.test(c.path)).length).toBe(0);
  expect(errors).toEqual([]);
});

test('guest: the banner can be hidden for the session, and the button goes to sign-in', async ({ page }) => {
  await hosted(page);
  await openSandbox(page);
  await page.locator('#guestHide').click();
  await expect(page.locator('#guestBar')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#syncBtn')).toHaveText('☁ Not saved: sign in');
  await expect(page.locator('#guestBar')).toHaveCount(0);
  await page.locator('#syncBtn').click();
  await expect(page).toHaveURL(/\/auth\/login$/);
});

test('guest: coming back from a failed sign-in explains what happened', async ({ page }) => {
  await hosted(page);
  await page.goto('/index.html?sandbox=1#signin=failed');
  await expect(page.locator('#guestBar')).toContainText('Sign-in did not work. Please try again.');
  expect(page.url()).not.toContain('signin=');
});

test('signing in with work already done as a guest keeps that work: it becomes the account\'s first save', async ({ page }) => {
  await page.addInitScript(k => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ lat: 48.25, lon: 11.5 })); }, SANDBOX_STATE);
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }] });
  const errors = await openSandbox(page);
  await expect(page.locator('#syncBtn')).toHaveText('☁ Synced');
  await expect(page.locator('#guestBar')).toHaveCount(0);
  const put = backend.calls.find(c => c.method === 'PUT' && c.path === '/api/state');
  const body = JSON.parse(put.body);
  expect(body.ifRev).toBe(0);
  expect(body.data.lat).toBe(48.25);
  expect(put.headers['x-eme-request']).toBe('1');
  expect(put.headers['x-eme-sandbox']).toBe('1');
  expect(put.headers.authorization).toBeUndefined();
  expect(errors).toEqual([]);
});

test('signed in: the account\'s saved state is loaded on a new browser', async ({ page }) => {
  await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }], state: { rev: 5, updatedAt: 'x', data: { lat: 10.5, lon: 20.5 } } });
  await openSandbox(page);
  await expect(page.locator('#syncBtn')).toHaveText('☁ Synced');
  // taking the server's copy reloads the page, so a read may land mid-navigation: try again
  await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}').lat, SANDBOX_STATE).catch(() => null)).toBe(10.5);
});

test('an expired access cookie is renewed quietly, once, without signing the user out', async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: false, canRefresh: true }, { signedIn: true, email: 'amy@example.com' }] });
  await openSandbox(page);
  await expect(page.locator('#syncBtn')).toHaveText('☁ Synced');
  expect(backend.count('POST', '/auth/refresh')).toBe(1);
  expect(backend.calls.find(c => c.path === '/auth/refresh').headers['x-eme-request']).toBe('1');
  await expect(page.locator('#guestBar')).toHaveCount(0);
});

test('a request refused mid-session renews the session and tries again', async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }], stateFirst401: true });
  await openSandbox(page);
  await expect(page.locator('#syncBtn')).toHaveText('☁ Synced');
  expect(backend.count('POST', '/auth/refresh')).toBe(1);
  expect(backend.count('GET', '/api/state')).toBe(2);
});

test('account panel: QRZ login is saved, checked for emptiness, and removed', async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }] });
  await openSandbox(page);
  await expect(page.locator('#syncBtn')).toHaveText('☁ Synced');
  await page.locator('#syncBtn').click();
  await expect(page.locator('#accountPanel')).toContainText('Signed in as amy@example.com');
  await expect(page.locator('#acctQrz')).toHaveText('No QRZ login saved. Add your own to look up callsigns.');
  await page.locator('#acctQrzSave').click();
  await expect(page.locator('#acctMsg')).toHaveText('Enter your QRZ username and password.');
  expect(backend.count('PUT', '/api/qrz/credentials')).toBe(0);
  await page.locator('#acctQrzUser').fill('ann'); await page.locator('#acctQrzPass').fill('secret pw');
  await page.locator('#acctQrzSave').click();
  await expect(page.locator('#acctMsg')).toHaveText('Saved. The password is not shown again.');
  await expect(page.locator('#acctQrz')).toHaveText('Your QRZ login is saved. Callsign lookups use it.');
  expect(JSON.parse(backend.calls.find(c => c.method === 'PUT' && c.path === '/api/qrz/credentials').body)).toEqual({ username: 'ann', password: 'secret pw' });
  await expect(page.locator('#acctQrzPass')).toHaveValue('');
  await page.locator('#acctQrzRemove').click();
  await expect(page.locator('#acctMsg')).toHaveText('Removed.');
  await expect(page.locator('#acctQrz')).toHaveText('No QRZ login saved. Add your own to look up callsigns.');
  await page.locator('#acctClose').click();
  await expect(page.locator('#accountPanel')).toHaveCount(0);
});

test('sign out: the cookies are cleared by the server, and this browser\'s copy is removed only if asked', async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }], state: { rev: 1, updatedAt: 'x', data: { lat: 1.5 } } });
  await openSandbox(page);
  await expect(page.locator('#syncBtn')).toHaveText('☁ Synced');
  let prompt = '';
  page.once('dialog', d => { prompt = d.message(); d.accept(); });
  await page.locator('#syncBtn').click();
  await page.locator('#acctSignOut').click();
  await expect(page).toHaveURL(/\/signed-out\.html$/);
  expect(prompt).toContain('Also remove the copy');
  expect(backend.count('POST', '/auth/logout')).toBe(1);
  expect(await page.evaluate(k => localStorage.getItem(k), SANDBOX_STATE)).toBeNull();
});

test('delete my account: asks first, deletes on the server, then signs out', async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }] });
  await openSandbox(page);
  await expect(page.locator('#syncBtn')).toHaveText('☁ Synced');
  await page.locator('#syncBtn').click();
  page.once('dialog', d => d.dismiss());
  await page.locator('#acctDelete').click();
  expect(backend.count('DELETE', '/api/account')).toBe(0);
  let prompt = '';
  page.once('dialog', d => { prompt = d.message(); d.accept(); });
  await page.locator('#acctDelete').click();
  await expect(page).toHaveURL(/\/signed-out\.html$/);
  expect(prompt).toContain('permanently deletes');
  expect(backend.count('DELETE', '/api/account')).toBe(1);
  expect(backend.calls.find(c => c.method === 'DELETE' && c.path === '/api/account').headers['x-eme-request']).toBe('1');
  expect(backend.count('POST', '/auth/logout')).toBe(1);
});

test('guests still get the ionosphere maps for the Faraday estimate', async ({ page }) => {
  const backend = await hosted(page);
  await openSandbox(page);
  await useStation(page, 432);
  await page.locator('#faraBtn').click();
  await expect.poll(() => backend.count('GET', '/api/ionosphere')).toBeGreaterThan(0);
});

for (const page of ['index.html', 'bands.html', 'qsomap.html', 'sites.html', 'obstructions.html', 'scan.html']) {
  test('hosted: ' + page + ' loads as a guest, with the sync button and banner and no errors', async ({ page: pg }) => {
    await hosted(pg);
    const errors = await openSandbox(pg, page);
    await expect(pg.locator('#syncBtn')).toHaveText('☁ Not saved: sign in');
    await expect(pg.locator('#guestBar')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
