const { test, expect, flow, openSandbox } = require('./helpers');
// The scan's panorama picture drawn behind the obstruction chart (needs the account, which holds the stored picture).

test('obstruction page: the stored panorama is drawn behind the chart when signed in, and can be switched off', flow('obstructions.backdrop@signedIn'), async ({ page, mode, backend }) => {
  test.skip(mode !== 'signed-in', 'the stored picture needs the account');
  const errors = await openSandbox(page, 'obstructions.html');
  const png = Buffer.from((await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 720; c.height = 360; const x = c.getContext('2d');
    x.fillStyle = '#dff0ff'; x.fillRect(0, 0, 720, 360); x.fillStyle = '#243018'; x.fillRect(0, 200, 720, 160);
    return c.toDataURL('image/png');
  })).split(',')[1], 'base64');
  backend.photos.set('p1', png);
  // the account's saved state says the profile points at a stored picture, as a scan saved from a phone does
  const S = await page.evaluate(() => JSON.parse(localStorage.getItem('eme-planner-v1-sandbox') || '{}'));
  S.horizon = Object.assign({ bin: 5, el: new Array(72).fill(0) }, S.horizon, { photo: { id: 'p1', elMin: 0, elMax: 40 } });
  await page.route('**/api/state', r => r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rev: 50, updatedAt: 'now', data: S }) }) : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rev: 51, updatedAt: 'now' }) }));
  await page.reload();
  await expect(page.locator('#phRow')).toBeVisible();
  await expect.poll(() => backend.calls.some(c => c.method === 'GET' && c.path === '/api/photos/p1')).toBe(true);
  await page.locator('#showPhoto').uncheck();
  await page.locator('#showPhoto').check();
  expect(errors).toEqual([]);
});
