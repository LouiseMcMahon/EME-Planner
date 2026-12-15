// The hosted app's two ways of being used, against a FAKE hosted backend (the browser's network calls are answered by the test, so nothing leaves the machine):
// as a guest (everything stays in this browser) and signed in (saved to the account). Always in sandbox mode, like the other E2E tests.
const { test, expect, flow, openSandbox, useStation, hosted, menuItem } = require('./helpers');
const SANDBOX_STATE = 'eme-planner-v1-sandbox';

test('guest: the whole planner works, nothing is sent to the server, and a banner says it is not saved', flow('auth.guestMode@signedOut', 'planner.settings@signedOut'), async ({ page }) => {
  const backend = await hosted(page);
  const errors = await openSandbox(page);
  await expect(page.locator('#guestBar')).toContainText('Not saved to an account');
  await expect(page.locator('#guestBar a')).toHaveText('Sign in or create an account');
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'guest');
  await page.locator('#lat').fill('51.5'); await page.locator('#lat').blur();
  await page.waitForTimeout(1800);
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k)).lat, SANDBOX_STATE)).toBe(51.5);
  expect(backend.calls.filter(c => /\/api\/(state|scans|photos)/.test(c.path)).length).toBe(0);
  expect(errors).toEqual([]);
});

test('guest: the banner can be hidden for the session, and the button goes to sign-in', flow('auth.guestBanner@signedOut'), async ({ page }) => {
  await hosted(page);
  await openSandbox(page);
  await page.locator('#guestHide').click();
  await expect(page.locator('#guestBar')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'guest');
  await expect(page.locator('#guestBar')).toHaveCount(0);
  await menuItem(page, 'menuSignIn');
  await expect(page).toHaveURL(/\/auth\/login$/);
});

test('guest: coming back from a failed sign-in explains what happened', flow('auth.signinFailed@signedOut'), async ({ page }) => {
  await hosted(page);
  await page.goto('/index.html?sandbox=1#signin=failed');
  await expect(page.locator('#guestBar')).toContainText('Sign-in did not work. Please try again.');
  expect(page.url()).not.toContain('signin=');
});

test('signing in with work already done as a guest keeps that work: it becomes the account\'s first save', flow('auth.firstSignin@signedIn'), async ({ page }) => {
  await page.addInitScript(k => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ lat: 48.25, lon: 11.5 })); }, SANDBOX_STATE);
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }] });
  const errors = await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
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

test('signed in: the account\'s saved state is loaded on a new browser', flow('auth.loadAccount@signedIn'), async ({ page }) => {
  await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }], state: { rev: 5, updatedAt: 'x', data: { lat: 10.5, lon: 20.5 } } });
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  // taking the server's copy reloads the page, so a read may land mid-navigation: try again
  await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}').lat, SANDBOX_STATE).catch(() => null)).toBe(10.5);
});

test('an expired access cookie is renewed quietly, once, without signing the user out', flow('auth.silentRefresh@signedIn'), async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: false, canRefresh: true }, { signedIn: true, email: 'amy@example.com' }] });
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  expect(backend.count('POST', '/auth/refresh')).toBe(1);
  expect(backend.calls.find(c => c.path === '/auth/refresh').headers['x-eme-request']).toBe('1');
  await expect(page.locator('#guestBar')).toHaveCount(0);
});

test('a request refused mid-session renews the session and tries again', flow('auth.retryAfter401@signedIn'), async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }], stateFirst401: true });
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  expect(backend.count('POST', '/auth/refresh')).toBe(1);
  expect(backend.count('GET', '/api/state')).toBe(2);
});

test('account panel: QRZ login is saved, checked for emptiness, and removed', flow('account.qrz@signedIn'), async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }] });
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  await menuItem(page, 'menuAccount');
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

test('account panel: a callsign is checked, saved and sent with the settings, shown on the menu button and offered as the QRZ username', flow('account.callsign@signedIn'), async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }] });
  await openSandbox(page);
  await menuItem(page, 'menuAccount');
  await page.locator('#acctCall').fill('g4 abc');
  await page.locator('#acctCallSave').click();
  await expect(page.locator('#acctMsg')).toContainText('does not look like a callsign');
  await page.locator('#acctCall').fill('g4abc');
  await page.locator('#acctCallSave').click();
  await expect(page.locator('#acctMsg')).toHaveText('Callsign saved.');
  await expect(page.locator('#menuBtn')).toHaveText('☰ G4ABC');
  await expect.poll(() => backend.calls.some(c => c.method === 'PUT' && c.path === '/api/state' && JSON.parse(c.body).data.callsign === 'G4ABC')).toBe(true);
  await page.locator('#acctClose').click();
  await menuItem(page, 'menuAccount');
  await expect(page.locator('#acctCall')).toHaveValue('G4ABC');
  await expect(page.locator('#acctQrzUser')).toHaveValue('G4ABC');
  await expect(page.locator('#acctStatus')).toContainText('Synced');
});

test('a saved callsign is still there after the page is reloaded, and signing out takes it away from this browser', flow('account.callsign@signedIn'), async ({ page }) => {
  await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }] });
  await openSandbox(page);
  await menuItem(page, 'menuAccount');
  await page.locator('#acctCall').fill('sm5/g4abc');
  await page.locator('#acctCallSave').click();
  await expect(page.locator('#menuBtn')).toHaveText('☰ SM5/G4ABC');
  await page.reload();
  await expect(page.locator('#menuBtn')).toHaveText('☰ SM5/G4ABC');
  await menuItem(page, 'menuSignOut');
  await expect(page).toHaveURL(/\/signed-out\.html$/);
  await page.goBack();
  await expect(page.locator('#menuBtn')).not.toHaveText(/G4ABC/);
});

test('sign out: the cookies are cleared by the server, and this browser\'s copy is always removed, with no question asked', flow('auth.signOut@signedIn'), async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }], state: { rev: 1, updatedAt: 'x', data: { lat: 1.5 } } });
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  let asked = false;
  page.on('dialog', d => { asked = true; d.dismiss(); });
  await menuItem(page, 'menuSignOut');
  await expect(page).toHaveURL(/\/signed-out\.html$/);
  expect(asked).toBe(false);
  expect(backend.count('POST', '/auth/logout')).toBe(1);
  expect(await page.evaluate(k => localStorage.getItem(k), SANDBOX_STATE)).toBeNull();
});

test('the menu has Account and Sign out for someone signed in, and Sign out signs them out', flow('auth.signOut@signedIn'), async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }] });
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  await page.locator('#menuBtn').click();
  await expect(page.locator('#menuPanel button[role=menuitem]')).toHaveText(['❓ Tour', 'Account', 'Sign out']);
  page.on('dialog', d => d.dismiss());
  await menuItem(page, 'menuSignOut');
  await expect(page).toHaveURL(/\/signed-out\.html$/);
  expect(backend.count('POST', '/auth/logout')).toBe(1);
  expect(await page.evaluate(k => localStorage.getItem(k), SANDBOX_STATE)).toBeNull();
});

test('a guest has no Account or Sign out in the menu, only Sign in', flow('auth.guestMode@signedOut'), async ({ page }) => {
  await hosted(page);
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'guest');
  await page.locator('#menuBtn').click();
  await expect(page.locator('#menuSignOut, #menuAccount')).toHaveCount(0);
  await expect(page.locator('#menuSignIn')).toHaveText('Sign in or create an account');
});

test('delete my account: asks first, deletes on the server, then signs out', flow('account.delete@signedIn'), async ({ page }) => {
  const backend = await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }] });
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  await menuItem(page, 'menuAccount');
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

test('guests still get the ionosphere maps for the Faraday estimate', flow('planner.faraday@signedOut'), async ({ page }) => {
  const backend = await hosted(page);
  await openSandbox(page);
  await useStation(page, 432);
  await page.locator('#faraBtn').click();
  await expect.poll(() => backend.count('GET', '/api/ionosphere')).toBeGreaterThan(0);
});

for (const page of ['index.html', 'bands.html', 'qsomap.html', 'sites.html', 'obstructions.html', 'scan.html', 'share.html']) {
  test('hosted: ' + page + ' loads as a guest, with the menu and banner and no errors', flow('pages.load@signedOut'), async ({ page: pg }) => {
    await hosted(pg);
    const errors = await openSandbox(pg, page);
    await expect(pg.locator('#menuBtn')).toHaveAttribute('data-sync', 'guest');
    await expect(pg.locator('#guestBar')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('when the sign-in has run out, the copy kept in this browser is removed and the page says to sign in again', flow('auth.retryAfter401@signedIn'), async ({ page }) => {
  await hosted(page, { me: [{ signedIn: true, email: 'amy@example.com' }], state: { rev: 1, updatedAt: 'x', data: { lat: 1.5 } } });
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k)).lat, SANDBOX_STATE)).toBe(1.5);
  await page.route('**/auth/me', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedIn: false, canRefresh: false }) }));
  await page.reload();                                    // the session cannot be renewed any more
  await expect(page.locator('#guestBar')).toContainText('You have been signed out');
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'guest');
  expect(await page.evaluate(k => (JSON.parse(localStorage.getItem(k) || '{}') || {}).lat, SANDBOX_STATE)).not.toBe(1.5);
});

test('a guest who never signed in keeps their work when the page is reloaded', flow('auth.guestMode@signedOut'), async ({ page }) => {
  await hosted(page);
  await openSandbox(page);
  await page.evaluate(k => localStorage.setItem(k, JSON.stringify({ lat: 2.5 })), SANDBOX_STATE);
  await page.reload();
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'guest');
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k)).lat, SANDBOX_STATE)).toBe(2.5);
});
