// How the page behaves in each sync state: no backend at all (static hosting), a backend that is unreachable or failing, a conflict between this
// browser and the account, and the local server's access-token sign-in (the real throwaway server, not the fake). Sandbox mode throughout.
const { test, expect, flow, openSandbox, hosted } = require('./helpers');
const SANDBOX_STATE = 'eme-planner-v1-sandbox', signedIn = { me: [{ signedIn: true, email: 'amy@example.com' }] };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const seedLocal = (page, doc) => page.addInitScript(([k, d]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(d)); }, [SANDBOX_STATE, doc]);

test('static hosting with no backend: the planner works and the menu has no account items', flow('sync.noBackend@signedOut'), async ({ page }) => {
  await page.route('**/api/ping', r => r.fulfill({ status: 404, body: 'not found' }));
  const errors = await openSandbox(page);
  await expect(page.locator('#lat')).toBeVisible();
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'none');
  await page.locator('#menuBtn').click();
  await expect(page.locator('#menuSignIn, #menuAccount, #menuSignOut')).toHaveCount(0);
  expect(errors.filter(e => !/api\/ping/.test(e))).toEqual([]);   // a static host answers the ping with 404: expected
});

test('signed in but the server cannot be reached: changes are queued and the button says so', flow('sync.offline@signedIn'), async ({ page }) => {
  await hosted(page, signedIn);
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  await page.route('**/api/state', r => r.abort());
  await page.locator('#lat').fill('53.5'); await page.locator('#lat').blur();
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'offline', { timeout: 10000 });
});

test('signed in but the server answers with an error: the button says Sync error and the page keeps working', flow('sync.error@signedIn'), async ({ page }) => {
  await hosted(page, signedIn);
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  await page.route('**/api/state', r => json(r, { error: 'database unavailable' }, 500));
  await page.locator('#lat').fill('53.5'); await page.locator('#lat').blur();
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'error', { timeout: 10000 });
  await expect(page.locator('#lat')).toHaveValue('53.5');
});

test('this browser and the account both changed: "keep this device" overwrites the account', flow('sync.conflictKeepLocal@signedIn'), async ({ page }) => {
  await seedLocal(page, { lat: 48.25 });
  const backend = await hosted(page, { me: signedIn.me, state: { rev: 3, updatedAt: 'x', data: { lat: 10.5 } } });
  let asked = '';
  page.on('dialog', d => { asked = d.message(); d.accept(); });
  await openSandbox(page);
  await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
  expect(asked).toContain('both have different changes');
  expect(backend.calls.some(c => c.method === 'PUT' && JSON.parse(c.body).data.lat === 48.25)).toBe(true);
});

test('this browser and the account both changed: "load the server" replaces this browser\'s copy', flow('sync.conflictTakeServer@signedIn'), async ({ page }) => {
  await seedLocal(page, { lat: 48.25 });
  const backend = await hosted(page, { me: signedIn.me, state: { rev: 3, updatedAt: 'x', data: { lat: 10.5 } } });
  page.on('dialog', d => d.dismiss());
  await openSandbox(page);
  await expect.poll(() => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}').lat, SANDBOX_STATE).catch(() => null)).toBe(10.5);
  expect(backend.calls.some(c => c.method === 'PUT')).toBe(false);
});
