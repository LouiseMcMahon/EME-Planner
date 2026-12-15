// The local server's access-token sign-in, against the real server. It has a server of its own (the 'token' project in playwright.config.js, token e2e-token),
// because the server locks an address out after 10 refused requests (server/server.js, 'brute-force limiter') and the other specs make a few unsigned
// requests on purpose: sharing a server would make this test depend on running first.
const { test, expect, flow, openSandbox } = require('./helpers');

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
