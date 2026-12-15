// The local server's access-token sign-in, against the real server. It has a server of its own (the 'token' project in playwright.config.js, token e2e-token),
// because the server locks an address out after 10 refused requests (server/server.js, 'brute-force limiter') and the other specs make a few unsigned
// requests on purpose: sharing a server would make this test depend on running first.
const { test, expect, flow, openSandbox, fill } = require('./helpers');

test('local server: a wrong access token is refused, the right one signs in and saves, and shift-click signs out', flow('token.signIn@signedIn', 'token.badToken@signedOut', 'token.signOut@signedIn'), async ({ page }) => {
  await openSandbox(page);
  await expect(page.locator('#syncBtn')).toHaveText('☁ Sign in to backend');
  page.once('dialog', d => d.accept('not-the-token'));
  await page.locator('#syncBtn').click();
  await expect(page.locator('#syncBtn')).toHaveText('☁ Sign in to backend');
  page.once('dialog', d => d.accept('e2e-token'));
  await page.locator('#syncBtn').click();
  await expect(page.locator('#syncBtn')).toHaveText('☁ Synced', { timeout: 10000 });
  await page.locator('#lat').fill('54.5'); await page.locator('#lat').blur();
  await expect(page.locator('#syncBtn')).toHaveText('☁ Synced', { timeout: 10000 });
  const saved = await page.evaluate(() => fetch('api/state', { headers: { Authorization: 'Bearer e2e-token', 'X-EME-Sandbox': '1' } }).then(r => r.json()));
  expect(saved.data.lat).toBe(54.5);
  page.once('dialog', d => d.accept());
  await page.locator('#syncBtn').click({ modifiers: ['Shift'] });
  await expect(page.locator('#syncBtn')).toHaveText('☁ Sign in to backend');
});

// Sharing a sked page against the real server, signed in with the token: the owner makes a link, and a visitor in a browser that has never signed in opens it.
// (Kept in this file, after the sign-in test: a page script's coverage of code that runs just before a reload is only recorded reliably for the first test of a worker.)
const AUTH = { Authorization: 'Bearer e2e-token', 'X-EME-Sandbox': '1' };
const OWNER = { lat: 51.5123, lon: -0.1234, freq: 144, horizon: { bin: 5, el: new Array(72).fill(3) }, margin: 1, minEl: 0, maxLoss: 3, season: 'auto',
  ants: { 144: { gain: 14, pw: 500, nf: 0.5, beam: 30 } }, sites: [{ id: 'garden', name: 'My secret garden', lat: 51.5123, lon: -0.1234, horizon: { bin: 5, el: new Array(72).fill(3) } }] };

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
  const visitor = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, timezoneId: 'UTC' })).newPage();
  await visitor.goto(link + '&sandbox=1');
  await expect(visitor.locator('#skWho')).toContainText('M7NHD · locator IO91wm');
  await expect(visitor.locator('#skYouForm')).toBeVisible();
  await visitor.locator('#gLoc').fill('FN31pr'); await visitor.locator('#gGain').fill('20'); await visitor.locator('#gPw').fill('100'); await visitor.locator('#gPw').blur();
  await expect(visitor.locator('tr.skwin')).toHaveCount(8);
  await visitor.context().close();
  // stopping ends the link
  page.once('dialog', d => d.accept());
  await page.locator('#shStop').click();
  await expect(page.locator('#shMsg')).toContainText('Sharing stopped.');
  expect((await request.get('/api/shared/' + code)).status()).toBe(404);
  expect(errors).toEqual([]);
});
