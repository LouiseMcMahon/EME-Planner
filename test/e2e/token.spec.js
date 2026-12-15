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
