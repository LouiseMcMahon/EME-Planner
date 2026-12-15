const { test, expect, flow, openSandbox } = require('./helpers');
// The live scanner with a fake camera (Chromium's built-in test pattern) and a fake compass: the readouts, hint, coverage strip and diagnostics
// must be drawn without errors, and saving a scan must produce a merged planner profile in the sandbox's own storage.
test.use({ permissions: ['camera'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

test('scanner draws its readouts from a fake camera and compass, without errors', flow('scan.readouts'), async ({ page }) => {
  await page.addInitScript(() => { if (window.DeviceOrientationEvent) DeviceOrientationEvent.requestPermission = async () => 'granted'; });   // the phone asks; this stand-in says yes
  const errors = await openSandbox(page, 'scan.html');
  await page.locator('#startBtn').click();
  await expect(page.locator('#live')).toBeVisible();
  // an absolute compass reading, phone upright in portrait, looking at the horizon, repeated so the reading never goes stale
  await page.evaluate(() => { const send = () => { const e = new Event('deviceorientationabsolute'); Object.assign(e, { alpha: 90, beta: 90, gamma: 0 }); window.dispatchEvent(e); }; send(); setInterval(send, 200); });
  await expect(page.locator('#hud')).toContainText('Heading', { timeout: 10000 });
  await expect(page.locator('#hud')).toContainText('compass: absolute');
  await expect(page.locator('#hud')).toContainText(/type: |looks like: |tagged: /);
  await expect(page.locator('#cover')).toContainText(/Seen \d+% of the circle/);
  await expect(page.locator('#tagInfo')).toContainText('Tagged by you:');
  await expect(page.locator('#diag')).toContainText('"absolute": true');
  expect(await page.locator('body').innerText()).not.toMatch(/NaN|undefined|Infinity/);
  expect(errors).toEqual([]);
});

// Opens the scanner with a fake, steady compass reading and starts it.
async function startScanner(page) {
  await page.addInitScript(() => { if (window.DeviceOrientationEvent) DeviceOrientationEvent.requestPermission = async () => 'granted'; });
  const errors = await openSandbox(page, 'scan.html');
  await page.locator('#startBtn').click();
  await expect(page.locator('#live')).toBeVisible();
  await page.evaluate(() => { const send = () => { const e = new Event('deviceorientationabsolute'); Object.assign(e, { alpha: window.__alpha === undefined ? 90 : window.__alpha, beta: 90, gamma: 0 }); window.dispatchEvent(e); }; send(); setInterval(send, 200); });
  await expect(page.locator('#hud')).toContainText('Heading', { timeout: 10000 });
  return errors;
}

test('scanner: turning round paints the panorama preview and says how much is pictured', flow('scan.readouts'), async ({ page }) => {
  const errors = await startScanner(page);
  // turn on the spot, a few degrees at a time, so the view keeps moving and new frames are added
  await page.evaluate(() => { let a = 90; setInterval(() => { a = (a + 12) % 360; window.__alpha = a; }, 150); });
  await expect(page.locator('#panoInfo')).toContainText(/Panorama: \d+% of the 0–40° band pictured so far/, { timeout: 20000 });
  await expect(page.locator('#panoPrev')).toBeVisible();
  expect(errors).toEqual([]);
});

test('scanner: calibrate on a landmark, mark an obstruction and measure the field of view', flow('scan.calibrate'), async ({ page }) => {
  const errors = await startScanner(page);
  // landmark: the crosshair is on true bearing 123
  page.once('dialog', d => d.accept('123'));
  await page.locator('#calLm').click();
  await expect(page.locator('#msg')).toContainText('Compass set so the crosshair reads 123° (landmark).');
  await expect(page.locator('#hud')).toContainText('compass: calibrated');
  await page.locator('#markBtn').click();
  await expect(page.locator('#msg')).toContainText('Marked: obstruction at 123°');
  // sun and moon need a location; without one the page says so (the sandbox has none until GPS or the planner provides it)
  await page.locator('#calSun').click();
  await expect(page.locator('#msg')).toContainText(/Set your location first|below the horizon|Compass set/);
  // field-of-view measurement starts and stops
  await page.locator('#fovBtn').click();
  await expect(page.locator('#fovBtn')).toContainText('Stop measuring');
  await expect(page.locator('#hint')).toContainText('Measuring FOV', { timeout: 5000 });
  await page.locator('#fovBtn').click();
  await expect(page.locator('#fovBtn')).toContainText('Measure FOV');
  await expect(page.locator('#msg')).toContainText('Stopped');
  // pause and resume
  await page.locator('#pauseBtn').click(); await expect(page.locator('#pauseBtn')).toContainText('Resume');
  await page.locator('#pauseBtn').click(); await expect(page.locator('#pauseBtn')).toContainText('Pause');
  expect(errors).toEqual([]);
});

test('scanner: save keeps the profile (on this phone only if not signed in, in the account if signed in), and it can be downloaded', flow('scan.save'), async ({ page, mode, backend }) => {
  const errors = await startScanner(page);
  await page.locator('#markBtn').click();
  // save: no backend is signed in, so it is kept on this phone only, and the planner state now holds a profile
  await page.locator('#saveBtn').click();
  await expect(page.locator('#saveDlg')).toBeVisible();
  if (mode === 'signed-in') {
    // the profile reached the account (the fake backend holds it) and the dialog says so
    await expect(page.locator('#saveTitle')).toContainText('✓ Saved');
    await expect(page.locator('#saveBody')).toContainText('Synced to your server');
    expect(backend.scans.size).toBe(1);
  } else {
    await expect(page.locator('#saveTitle')).toContainText('Saved on this phone only');
    await expect(page.locator('#saveBody')).toContainText('not backed up');
    if (backend) expect(backend.scans.size).toBe(0);
  }
  await page.locator('#saveClose').click();
  const stored = await page.evaluate(() => { const k = Object.keys(localStorage).find(x => /planner/.test(x)); return JSON.parse(localStorage.getItem(k)); });
  expect(Array.isArray(stored.horizon.el) && stored.horizon.el.length > 0).toBe(true);
  const download = page.waitForEvent('download');
  await page.locator('#dlBtn').click();
  const file = await download, json = JSON.parse(require('fs').readFileSync(await file.path(), 'utf8'));
  expect(json.el.length).toBe(stored.horizon.el.length);
  expect(await page.locator('body').innerText()).not.toMatch(/NaN|undefined|Infinity/);
  expect(errors).toEqual([]);
});
