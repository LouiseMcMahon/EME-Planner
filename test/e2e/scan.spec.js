const { test, expect, flow, openSandbox } = require('./helpers');
// The live scanner with a fake camera (Chromium's built-in test pattern) and a fake compass: the readouts, hint, coverage strip and diagnostics
// must be drawn without errors, and saving a scan must produce a merged planner profile in the sandbox's own storage.
test.use({ permissions: ['camera'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
// A phone: the page checks for motion sensors before it lets you start, so give it a sensor that sends readings (the phone asks; this stand-in says yes).
const fakeSensors = page => page.addInitScript(() => {
  if (window.DeviceOrientationEvent) DeviceOrientationEvent.requestPermission = async () => 'granted';
  setInterval(() => { const e = new Event('deviceorientation'); Object.assign(e, { alpha: 90, beta: 90, gamma: 0 }); window.dispatchEvent(e); }, 100);
});
// A computer: no motion sensors. (Some test machines do report readings, so take them away rather than rely on the browser having none.)
const noSensors = page => page.addInitScript(() => {
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, ...rest) { return /^deviceorientation/.test(type) ? undefined : add.call(this, type, ...rest); };
  if (window.DeviceOrientationEvent) delete DeviceOrientationEvent.requestPermission;
});
const statusKnown = page => page.waitForFunction(() => window.Sync && window.Sync.status !== 'unknown', null, { timeout: 5000 });
const CODE = 'AbCdEfGhIjKlMnOpQrStUv';

test('scanner draws its readouts from a fake camera and compass, without errors', flow('scan.readouts'), async ({ page }) => {
  await fakeSensors(page);   // the phone asks; this stand-in says yes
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
  await fakeSensors(page);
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

// ---- a device without sensors, and signing a phone in with a QR code ----
test('a computer (no camera sensors) cannot start the scanner and is pointed to a phone, a QR code or signing in', async ({ page, mode, backend }) => {
  await noSensors(page);
  if (mode === 'local') await page.addInitScript(() => localStorage.setItem('eme-sync', JSON.stringify({ token: 'e2e-token' })));   // signed in to the local server
  const errors = await openSandbox(page, 'scan.html');
  await expect(page.locator('#sensorMsg')).toContainText('cannot scan the skyline', { timeout: 5000 });
  await expect(page.locator('#sensorMsg')).toContainText('phone or tablet');
  await expect(page.locator('#startBtn')).toBeDisabled();
  await page.locator('#startBtn').click({ force: true });
  await expect(page.locator('#live')).toBeHidden();
  await expect(page.locator('#phoneCard')).toBeVisible();
  if (mode === 'guest' || mode === 'live-guest') {          // the live preview has no fake backend to count calls on
    await expect(page.locator('#phoneText')).toContainText('Sign in or create an account');
    await expect(page.locator('#phoneSignin')).toHaveAttribute('href', 'auth/login');
    await expect(page.locator('#phoneShow')).toBeHidden();
    if (backend) expect(backend.count('POST', '/auth/handoff/seal')).toBe(0);
  } else {
    await expect(page.locator('#phoneSignin')).toBeHidden();
    await page.locator('#phoneShow').click();
    await expect(page.locator('#phoneQr')).toBeVisible();
    await expect(page.locator('#qrHint')).toContainText(mode === 'local' ? 'access token' : '2 minutes');
    expect(await page.locator('#qrCanvas').evaluate(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 0) dark++; return dark > 200 && c.width > 100; })).toBe(true);
    if (mode === 'signed-in') {
      await expect(page.locator('#qrTimer')).toContainText('Valid for');
      expect(backend.count('POST', '/auth/handoff/seal')).toBe(1);
      expect(backend.count('POST', '/api/handoff')).toBe(1);
      expect(JSON.parse(backend.calls.find(c => c.path === '/api/handoff').body).sealed).toHaveLength(60);
    }
  }
  expect(await page.locator('body').innerText()).not.toMatch(/NaN|undefined|Infinity/);
  // In local mode every test shares one server, and other tests' missing tokens can lock the address out for a while (429), whatever this page does.
  expect(errors.filter(e => mode !== 'local' || !/429/.test(e))).toEqual([]);
});

test('a phone (with motion sensors) can start the scanner', async ({ page, mode }) => {
  await fakeSensors(page);
  if (mode === 'local') await page.addInitScript(() => localStorage.setItem('eme-sync', JSON.stringify({ token: 'e2e-token' })));   // a wrong or missing token counts toward the local server's lock-out
  await openSandbox(page, 'scan.html');
  await expect(page.locator('#startBtn')).toBeEnabled({ timeout: 5000 });
  await expect(page.locator('#sensorMsg')).toHaveText('');
});

test('scanning the QR code on a phone asks first, then signs the phone in', async ({ page, mode, backend }) => {
  test.skip(mode !== 'guest', 'only a phone that is not signed in is asked');
  await fakeSensors(page);
  backend.issue(CODE, 'S'.repeat(60));                                       // the other screen made this code
  await page.goto('/scan.html?sandbox=1#handoff=' + CODE);
  await statusKnown(page);
  await expect(page.locator('#phoneIn')).toBeVisible();
  await expect(page.locator('#phoneInTitle')).toHaveText('Sign this phone in?');
  expect(page.url()).not.toContain('handoff');                              // the code works once: it does not stay in the address bar
  expect(backend.count('POST', '/api/handoff/take')).toBe(0);              // nothing happens until they say yes
  await Promise.all([page.waitForNavigation(), page.locator('#phoneInYes').click()]);
  expect(backend.count('POST', '/api/handoff/take')).toBe(1);
  expect(backend.count('POST', '/auth/handoff/redeem')).toBe(1);
  expect(JSON.parse(backend.calls.find(c => c.path === '/auth/handoff/redeem').body).sealed).toBeTruthy();
});

test('a phone that says no, or a code that has run out, is not signed in', async ({ page, mode, backend }) => {
  test.skip(mode !== 'guest', 'only a phone that is not signed in is asked');
  await page.goto('/scan.html?sandbox=1#handoff=' + CODE);
  await statusKnown(page);
  await page.locator('#phoneInNo').click();
  await expect(page.locator('#phoneIn')).toBeHidden();
  expect(backend.count('POST', '/api/handoff/take')).toBe(0);
  await page.goto('about:blank');                                            // a fresh load, not just a new #
  await page.goto('/scan.html?sandbox=1#handoff=' + CODE);
  await statusKnown(page);
  await page.locator('#phoneInYes').click();                                // the fake server has nothing under this code: it was never made
  await expect(page.locator('#msg')).toContainText('run out or was already used');
  await expect(page.locator('#phoneIn')).toBeHidden();
  expect(backend.count('POST', '/auth/handoff/redeem')).toBe(0);
});

test('a phone that is already signed in just drops the code from the address', async ({ page, mode, backend }) => {
  test.skip(mode !== 'signed-in', 'needs a signed-in phone');
  await page.goto('/scan.html?sandbox=1#handoff=' + CODE);
  await statusKnown(page);
  await expect(page.locator('#phoneIn')).toBeHidden();
  expect(page.url()).not.toContain('handoff');
  expect(backend.count('POST', '/api/handoff/take')).toBe(0);
});

// A picture with a plain building on the left and bushy foliage on the right, as the page's own camera pipeline would hand it to the network.
const aiPicture = () => {
  const W = 360, H = 270, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = '#c9d4e0'; x.fillRect(0, 0, W, H); x.fillStyle = '#8a4b3a'; x.fillRect(0, 100, 180, 170);
  x.fillStyle = '#5b6670'; x.beginPath(); x.moveTo(0, 100); x.lineTo(90, 60); x.lineTo(180, 100); x.fill(); x.fillStyle = '#2f5d2a';
  for (let i = 0; i < 400; i++) { x.beginPath(); x.arc(180 + ((i * 37) % 180), 95 + ((i * 53) % 160), 8 + (i % 10), 0, 7); x.fill(); }
  const ys = new Float32Array(W).fill(85); for (let i = 0; i < 180; i++) ys[i] = 100 - 40 * (1 - Math.abs(i - 90) / 90);
  const S = window.__scan;
  return S.ai.submit({ data: x.getImageData(0, 0, W, H).data, W, H }, { ys, W, H, fpx: W * 0.9, basis: window.Orient.cameraBasis(40, 90, 0, 0), offset: 0 });
};

test('camera AI: loads once, types the obstructions in a picture, and can be turned off', flow('scan.cameraAi'), async ({ page }) => {
  test.setTimeout(120000);
  const errors = await openSandbox(page, 'scan.html');
  await expect(page.locator('#useAi')).toBeChecked();
  await expect(page.locator('#aiInfo')).toContainText('Camera AI: on', { timeout: 90000 });
  expect(await page.evaluate(aiPicture)).toBe(true);
  await page.waitForFunction(() => window.__scan.scanner.cells.some(c => c.sv[0] > 100) && window.__scan.scanner.cells.some(c => c.sv[1] > 100), null, { timeout: 30000 });
  const kinds = await page.evaluate(() => window.__scan.scanner.cells.map((c, i) => window.__scan.scanner.typeFor(i, null)).filter(t => t && t.source === 'seg').map(t => t.ty));
  expect(kinds).toContain(0); expect(kinds).toContain(2);                    // the building is solid, the bushes are foliage (saved as evergreen)
  // turn it off: the page says so, remembers it, and does not download again after a reload
  await page.locator('#useAi').uncheck();
  await expect(page.locator('#aiInfo')).toContainText('Camera AI is off');
  await page.reload();
  await expect(page.locator('#useAi')).not.toBeChecked();
  await expect(page.locator('#aiInfo')).toContainText('Camera AI is off');
  expect(await page.evaluate(() => window.__scan.ai.state.phase)).toBe('idle');
  expect(errors).toEqual([]);
});
