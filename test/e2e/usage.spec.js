// Anonymous usage counts: a page load sends one request with only an event name, and nothing is sent in the sandbox, with Do Not Track, or on localhost.
// The test pages are opened under a made-up public host name that is answered from the local server, because counts are never sent from localhost.
const { test, expect, flow, hosted } = require('./helpers');
const HOST = 'http://eme.example.org';
const signedIn = { me: [{ signedIn: true, email: 'amy@example.com' }] };

// Opens a page as a real visitor would (a browser that is not automated). Returns the counts the server would have received.
async function visit(page, baseURL, file, { dnt = null, signed = false } = {}) {
  const seen = [];
  await page.addInitScript(d => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    if (d) Object.defineProperty(navigator, 'doNotTrack', { get: () => d });
    try { for (const k of ['eme-tour', 'eme-tour-obstructions', 'eme-tour-sandbox', 'eme-tour-obstructions-sandbox']) localStorage.setItem(k, JSON.stringify({ version: 1, outcome: 'skipped' })); } catch (e) { /* ignore */ }
  }, dnt);
  await page.route(HOST + '/**', async r => r.fulfill({ response: await r.fetch({ url: r.request().url().replace(HOST, baseURL) }) }));
  if (signed) await hosted(page, signedIn);
  await page.route(HOST + '/api/event', r => { const q = r.request(); seen.push({ method: q.method(), body: JSON.parse(q.postData()), headers: q.headers() }); r.fulfill({ status: 202, contentType: 'application/json', body: '{"ok":true}' }); });
  await page.goto(HOST + '/' + file);
  await page.waitForLoadState('load');
  return seen;
}

test('a page load sends one count with only the event name', flow('usage.count'), async ({ page, baseURL }) => {
  const seen = await visit(page, baseURL, 'index.html');
  await expect.poll(() => seen.length).toBe(1);
  expect(seen[0].method).toBe('POST');
  expect(seen[0].body).toEqual({ name: 'page_view' });
  expect(seen[0].headers['x-eme-request']).toBe('1');
  expect(Object.keys(seen[0].headers).filter(h => /^(authorization|cookie)$/.test(h))).toEqual([]);
});

test('signed in: a page load sends the same anonymous count', flow('usage.count@signedIn'), async ({ page, baseURL }) => {
  const seen = await visit(page, baseURL, 'index.html', { signed: true });
  await expect.poll(() => seen.length).toBe(1);
  expect(seen[0].body).toEqual({ name: 'page_view' });
  expect(Object.keys(seen[0].headers).filter(h => /^(authorization|cookie)$/.test(h))).toEqual([]);
});

test('nothing is counted in the sandbox, with Do Not Track on, or on localhost', flow('usage.count'), async ({ page, baseURL }) => {
  const sandbox = await visit(page, baseURL, 'index.html?sandbox=1');
  await expect(page.locator('#sandboxBar')).toBeVisible();
  const dnt = await visit(await page.context().newPage(), baseURL, 'index.html', { dnt: '1' });
  const local = [];
  const p3 = await page.context().newPage();
  await p3.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  await p3.route('**/api/event', r => { local.push(1); r.fulfill({ status: 202, body: '{}' }); });
  await p3.goto(baseURL + '/index.html');
  await p3.waitForLoadState('networkidle');
  expect([sandbox.length, dnt.length, local.length]).toEqual([0, 0, 0]);
});
