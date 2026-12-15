// Tests against a REAL deployed copy of the app: the pull request's preview (https://pr-<number>.preview.emeplanner.com), with its real CloudFront, WAF,
// Lambdas, Cognito and database. Run by .github/workflows/preview.yml after each deploy (E2E_LIVE_URL=... npx playwright test --project=live-*).
// Always in sandbox mode, and the preview holds no real data: it is destroyed when the pull request closes.
//   live-guest      the API and the security of the edge, as an anonymous visitor
//   live-signed-in  a real sign-in through Cognito's login page, with a test account made for this run (E2E_LIVE_USER / E2E_LIVE_PASSWORD)
const { test, expect, openSandbox } = require('./helpers.js');

test.describe('live, not signed in', () => {
  test.skip(({ mode }) => mode !== 'live-guest');

  test('the API answers, and refuses what needs a session', async ({ request }) => {
    const ping = await request.get('api/ping');
    expect(ping.status()).toBe(200);
    expect(await ping.json()).toMatchObject({ ok: true, auth: 'session' });
    for (const p of ['api/state', 'api/scans', 'api/qrz']) expect((await request.get(p)).status(), p).toBe(401);
    expect(await (await request.get('auth/me')).json()).toMatchObject({ signedIn: false });
  });

  test('a request from another site is refused, and the sign-in redirect goes to Cognito', async ({ request }) => {
    expect((await request.post('auth/refresh')).status()).toBe(403);
    expect((await request.put('api/state', { data: '{}', headers: { 'content-type': 'application/json', origin: 'https://evil.example' } })).status()).toBeGreaterThanOrEqual(401);
    const login = await request.get('auth/login', { maxRedirects: 0 });
    expect(login.status()).toBe(302);
    expect(login.headers().location).toMatch(/^https:\/\/[a-z0-9-]+\.auth\.eu-west-1\.amazoncognito\.com\/oauth2\/authorize\?/);
    expect(login.headers()['set-cookie']).toMatch(/__Host-eme_pre=.*Secure.*HttpOnly|__Host-eme_pre=.*HttpOnly.*Secure/i);
  });

  test('guests get the ionosphere maps, and they are real', async ({ request }) => {
    const r = await request.get('api/ionosphere');
    expect(r.status()).toBe(200);
    const d = await r.json();
    expect(d.maps.length).toBeGreaterThan(0);
    expect(d.grid.nlat).toBeGreaterThan(10);
  });

  test('security headers are on the pages, and server files are not served', async ({ request }) => {
    const h = (await request.get('index.html')).headers();
    expect(h['strict-transport-security']).toContain('max-age=');
    expect(h['content-security-policy']).toContain("default-src 'self'");
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
    for (const p of ['server/server.js', 'package.json', '.env', 'infra/envs/prod/main.tf']) expect((await request.get(p)).status(), p).toBeGreaterThanOrEqual(400);
  });

  test('a guest page loads with the banner, saves nothing to the account, and has no errors', async ({ page }) => {
    const errors = await openSandbox(page);
    await expect(page.locator('#guestBar')).toContainText('Not saved to an account');
    await expect(page.locator('#syncBtn')).toHaveText('☁ Not saved: sign in');
    expect(errors.filter(e => !/status of 401/.test(e))).toEqual([]);
  });
});

const { E2E_LIVE_USER: user, E2E_LIVE_PASSWORD: password } = process.env;

// Signs in on Cognito's own login page: the email, then the password, then back in the app.
async function signIn(page) {
  await page.goto('auth/login');
  await page.locator('input[name=username]').fill(user);
  await page.locator('button[type=submit]').click();
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').first().click();
  await expect(page).toHaveURL(/\/(\?|#|$)/);
}

const synced = page => expect(page.locator('#syncBtn')).toHaveText('☁ Synced', { timeout: 20000 });
const signedIn = async page => (await (await page.request.get('auth/me')).json()).signedIn;

// A change is saved to the account (the database), so a browser with nothing stored gets it back from the server.
async function saveAndRestore(page) {
  await page.locator('#lat').fill('52.25'); await page.locator('#lat').blur();
  await expect.poll(async () => (await (await page.request.get('api/state', { headers: { 'x-eme-sandbox': '1' } })).json()).data?.lat, { timeout: 20000 }).toBe(52.25);
  await page.evaluate(() => localStorage.clear());
  await page.goto('index.html?sandbox=1');
  await synced(page);
  await expect(page.locator('#lat')).toHaveValue('52.25');
}

// A saved profile round trip through the API, the database and back.
async function profileRoundTrip(page) {
  const made = await page.evaluate(() => window.Sync.scans.create({ label: 'live test', source: 'manual', bin: 5, el: Array.from({ length: 72 }, (_, i) => i % 7), lat: 52.25, lon: -1.5 }));
  expect(made.ok).toBe(true);
  const list = await page.evaluate(() => window.Sync.scans.list());
  const mine = list.json.find(x => x.label === 'live test');
  expect(mine).toBeTruthy();
  expect((await page.evaluate(i => window.Sync.scans.get(i), mine.id)).json.el).toEqual(Array.from({ length: 72 }, (_, i) => i % 7));
  expect((await page.evaluate(i => window.Sync.scans.del(i), mine.id)).ok).toBe(true);
}

// The account panel shows who is signed in and that no QRZ login is saved; the session cookies are invisible to page scripts.
async function accountPanel(page) {
  await page.locator('#syncBtn').click();
  await expect(page.locator('#accountPanel')).toContainText('Signed in as ' + user);
  await expect(page.locator('#acctQrz')).toHaveText('No QRZ login saved. Add your own to look up callsigns.');
  await page.locator('#acctClose').click();
  expect(await page.evaluate(() => document.cookie)).not.toMatch(/eme_(at|rt)/);
}

test.describe('live, signed in', () => {
  test.skip(({ mode }) => mode !== 'live-signed-in');

  test('sign in, save, come back on a clean browser and find it, use the account panel, sign out', async ({ page }) => {
    test.setTimeout(120000);
    expect(user && password, 'E2E_LIVE_USER and E2E_LIVE_PASSWORD must be set').toBeTruthy();
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await signIn(page);
    await page.goto('index.html?sandbox=1');
    await synced(page);
    await expect(page.locator('#guestBar')).toHaveCount(0);
    await saveAndRestore(page);
    await profileRoundTrip(page);
    await accountPanel(page);
    page.once('dialog', d => d.accept());
    await expect(page.locator('#signOutBtn')).toBeVisible();
    await page.locator('#signOutBtn').click();
    await expect.poll(() => signedIn(page)).toBe(false);
    expect(errors).toEqual([]);
  });

  test('delete my account: the account is really gone and cannot sign in again', async ({ page }) => {
    test.setTimeout(120000);
    await signIn(page);
    await page.goto('index.html?sandbox=1');
    await synced(page);
    page.on('dialog', d => d.accept());
    await page.locator('#syncBtn').click();
    await page.locator('#acctDelete').click();
    await expect.poll(() => signedIn(page), { timeout: 20000 }).toBe(false);
    await page.goto('auth/login');
    await page.locator('input[name=username]').fill(user);
    await page.locator('button[type=submit]').click();
    await expect(page.locator('input[type=password]')).toHaveCount(0, { timeout: 10000 });   // Cognito no longer knows the address
  });
});
