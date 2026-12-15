// The local server's access-token sign-in, against the real server. It has a server of its own (the 'token' project in playwright.config.js, token e2e-token),
// because the server locks an address out after 10 refused requests (server/server.js, 'brute-force limiter') and the other specs make a few unsigned
// requests on purpose: sharing a server would make this test depend on running first.
const { test, expect, flow, openSandbox, menuItem } = require('./helpers');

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
