// The local server's access-token sign-in, against the real server. It has a server of its own (the 'token' project in playwright.config.js, token e2e-token),
// because the server locks an address out after 10 refused requests (server/server.js, 'brute-force limiter') and the other specs make a few unsigned
// requests on purpose: sharing a server would make this test depend on running first.
const { test, expect, flow, openSandbox, menuItem, fill } = require('./helpers');

test('local server: a wrong access token is refused, the right one signs in and saves, and the menu signs out', flow('token.signIn@signedIn', 'token.badToken@signedOut', 'token.signOut@signedIn'), async ({ page }) => {
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'signin');
  page.once('dialog', d => d.accept('not-the-token'));
  await menuItem(page, 'menuSignIn');
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'signin');
  page.once('dialog', d => d.accept('e2e-token'));
  await menuItem(page, 'menuSignIn');
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced', { timeout: 10000 });
  await page.locator('#lat').fill('54.5'); await page.locator('#lat').blur();
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced', { timeout: 10000 });
  const saved = await page.evaluate(() => fetch('api/state', { headers: { Authorization: 'Bearer e2e-token', 'X-EME-Sandbox': '1' } }).then(r => r.json()));
  expect(saved.data.lat).toBe(54.5);
  page.once('dialog', d => d.accept());
  await menuItem(page, 'menuSignOut');
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'signin');
});

test('local server: the account panel has a callsign but no QRZ login, and the callsign is saved on the server and can be cleared', flow('account.callsign@signedIn'), async ({ page }) => {
  await openSandbox(page);
  page.once('dialog', d => d.accept('e2e-token'));
  await menuItem(page, 'menuSignIn');
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced', { timeout: 10000 });
  await menuItem(page, 'menuAccount');
  await expect(page.locator('#accountPanel')).toContainText('Signed in to the local server.');
  await expect(page.locator('#acctQrzUser, #acctDelete')).toHaveCount(0);
  const serverCall = () => page.evaluate(() => fetch('api/state', { headers: { Authorization: 'Bearer e2e-token', 'X-EME-Sandbox': '1' } }).then(r => r.json()).then(j => j.data && j.data.callsign));
  await page.locator('#acctCall').fill('m7ncd/p');
  await page.locator('#acctCallSave').click();
  await expect(page.locator('#menuBtn')).toHaveText('☰ M7NCD/P');
  await expect.poll(serverCall).toBe('M7NCD/P');
  await page.locator('#acctCall').fill('');
  await page.locator('#acctCallSave').click();
  await expect(page.locator('#menuBtn')).toHaveText('☰ Menu');
  await expect.poll(serverCall).toBeUndefined();
  await page.locator('#acctSync').click();                  // Sync now
  await expect(page.locator('#acctStatus')).toContainText('Synced');
  await page.locator('#acctClose').click();
  await expect(page.locator('#accountPanel')).toHaveCount(0);
});

// Sharing a sked page against the real server, signed in with the token: the owner makes a link, and a visitor in a browser that has never signed in opens it.
// (Kept in this file, after the sign-in test: a page script's coverage of code that runs just before a reload is only recorded reliably for the first test of a worker.)
const AUTH = { Authorization: 'Bearer e2e-token', 'X-EME-Sandbox': '1' };
const OWNER = { lat: 51.5123, lon: -0.1234, freq: 144, horizon: { bin: 5, el: new Array(72).fill(3) }, margin: 1, minEl: 0, maxLoss: 3, season: 'auto',
  ants: { 144: { gain: 14, pw: 500, nf: 0.5, beam: 30 } }, sites: [{ id: 'garden', name: 'My secret garden', lat: 51.5123, lon: -0.1234, horizon: { bin: 5, el: new Array(72).fill(3) } }] };

// A browser that has never signed in opens the link: the planner with their station added, then the simpler page with windows.
async function visitAsGuest(browser, link) {
  const visitor = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, timezoneId: 'UTC' })).newPage();
  await visitor.goto(link + '&sandbox=1');
  await expect(visitor.locator('#sharedBar')).toContainText('M7NHD shared their station');
  await expect(visitor.locator('#mutualName')).toHaveText('M7NHD');
  await visitor.goto(link.replace('index.html', 'sked.html') + '&sandbox=1');
  await expect(visitor.locator('#skWho')).toContainText('M7NHD · locator IO91wm');
  await expect(visitor.locator('#skYouForm')).toBeVisible();
  await visitor.locator('#gLoc').fill('FN31pr'); await visitor.locator('#gGain').fill('20'); await visitor.locator('#gPw').fill('100'); await visitor.locator('#gPw').blur();
  await expect(visitor.locator('tr.skwin')).toHaveCount(8);
  await visitor.context().close();
}

test('local server: the owner shares a link, a visitor with no sign-in sees only the public view and gets windows, and stopping ends it', flow('share.owner@signedIn'), async ({ page, request, browser }) => {
  await request.delete('/api/sandbox', { headers: AUTH });
  await request.put('/api/state', { headers: AUTH, data: { ifRev: 0, data: OWNER } });
  await page.addInitScript(() => localStorage.setItem('eme-sync-sandbox', JSON.stringify({ token: 'e2e-token', rev: 0, dirty: false, last: null })));
  const errors = await openSandbox(page, 'share.html');
  await fill(page, 'shLabel', 'M7NHD');
  await page.locator('#shSave').click();
  await expect(page.locator('#shMsg')).toContainText('Saved.');
  const link = await page.locator('#shLink').inputValue(), code = link.split('=').pop();
  // anyone with the code, no token: the public view, and nothing from the rest of the owner's data
  const open = await request.get('/api/shared/' + code);
  expect(open.status()).toBe(200);
  const view = await open.json();
  expect(view).toMatchObject({ label: 'M7NHD', loc: 'IO91wm', bands: [144] });
  expect(JSON.stringify(view)).not.toMatch(/secret garden|51\.5123|0\.1234|sites/);
  // the owner's own routes still need the token
  expect((await request.get('/api/share')).status()).toBe(401);
  // a visitor in a browser that has never signed in
  await visitAsGuest(browser, link);
  // stopping ends the link
  page.once('dialog', d => d.accept());
  await page.locator('#shStop').click();
  await expect(page.locator('#shMsg')).toContainText('Sharing stopped.');
  expect((await request.get('/api/shared/' + code)).status()).toBe(404);
  expect(errors).toEqual([]);
});
