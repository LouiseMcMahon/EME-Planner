const { test, expect } = require('@playwright/test');
const { openSandbox } = require('./helpers');
// The live scanner with a fake camera (Chromium's built-in test pattern) and a fake compass: the readouts, hint, coverage strip and diagnostics
// must be drawn without errors, and saving a scan must produce a merged planner profile in the sandbox's own storage.
test.use({ permissions: ['camera'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

test('scanner draws its readouts from a fake camera and compass, without errors', async ({ page }) => {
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
