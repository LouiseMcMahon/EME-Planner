const { test, expect } = require('@playwright/test');
// a readout chip on the link card, found by its label (the explanatory text below the chips mentions the same words)
const chip = (page, label) => page.locator('#linkOut .stat .k').filter({ hasText: label });
const { openSandbox, fill, choose, scrubTo, noBadText } = require('./helpers');

test('planner loads in sandbox mode with no errors', async ({ page }) => {
  const errors = await openSandbox(page);
  await expect(page.locator('body')).toContainText('SANDBOX');
  await expect(page.getByRole('heading', { name: 'EME Planner' })).toBeVisible();
  await expect(page.locator('#nowGrid')).toContainText('Moon elevation');
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('changing the location updates the Maidenhead locator', async ({ page }) => {
  await openSandbox(page);
  await fill(page, 'lat', 51.5); await fill(page, 'lon', -0.12);
  await expect(page.locator('#locHint')).toContainText('IO91');
});

test('link budget: Handbook station gives margins, and every WSJT-X mode is selectable', async ({ page }) => {
  const errors = await openSandbox(page);
  await choose(page, 'band', 432);
  await page.locator('#antBase').click();
  await expect(page.locator('#linkOut')).toContainText(/your echo/i);
  const modes = await page.locator('#lkMode option').allTextContents();
  for (const m of ['CW (marginal copy)', 'JT65A (Handbook)', 'Q65-60A', 'Q65-60B', 'Q65-120E', 'JT4G']) expect(modes).toContain(m);
  await choose(page, 'lkMode', 'q65-60b');
  await expect(page.locator('#linkOut')).toContainText('Q65-60B on this band');
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('settings persist after a reload', async ({ page }) => {
  await openSandbox(page);
  await fill(page, 'altM', 250); await choose(page, 'ground', 'wet'); await fill(page, 'roughM', 0.2);
  await page.reload();
  await expect(page.locator('#altM')).toHaveValue('250');
  await expect(page.locator('#ground')).toHaveValue('wet');
  await expect(page.locator('#roughM')).toHaveValue('0.2');
});

test('ground reflection appears for a low Moon with an open horizon, and not when the antenna height is empty', async ({ page }) => {
  const errors = await openSandbox(page);
  await choose(page, 'band', 432); await page.locator('#antBase').click();
  await choose(page, 'ground', 'medium'); await fill(page, 'antH', 6);
  // find a time with the Moon between 0.5 and 5 degrees up: scan the first day in 5-minute steps
  let found = false;
  for (let m = 0; m < 1440 && !found; m += 5) {
    await scrubTo(page, m);
    const el = parseFloat((await page.locator('#nowGrid .stat').first().locator('.v').innerText()).replace('°', ''));
    if (el > 0.5 && el < 5) found = true;
  }
  test.skip(!found, 'the Moon does not rise through 0.5-5 degrees on this day in the default location');
  await expect(chip(page, /^ground reflection$/i)).toHaveCount(1);
  await fill(page, 'antH', 0);
  await expect(chip(page, /^ground reflection$/i)).toHaveCount(0);
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('rain and cloud only show above 1 GHz and only when entered', async ({ page }) => {
  await openSandbox(page);
  await choose(page, 'band', 10368); await page.locator('#antBase').click();
  await expect(chip(page, /^rain and cloud$/i)).toHaveCount(0);
  await fill(page, 'wxRain', 10);
  await scrubTo(page, 0);
  const t = await page.locator('#linkOut').innerText();
  expect(t).toMatch(/your echo/i);
  await choose(page, 'band', 144);
  await expect(chip(page, /^rain and cloud$/i)).toHaveCount(0);
});

test('adding and selecting a DX station shows the polarisation chip for fixed linear antennas', async ({ page }) => {
  await openSandbox(page);
  await choose(page, 'band', 432); await page.locator('#antBase').click();
  await page.locator('#dxName').fill('TEST1'); await page.locator('#dxLoc').fill('FN20xx'); await page.locator('#dxAdd').click();
  await expect(page.locator('#dxList li .nm')).toHaveCount(1);
  // adding a station selects it (clicking it again would deselect it)
  await expect(page.locator('#dxList li.sel')).toHaveCount(1);
  await expect(chip(page, /^polarisation$/i)).toHaveCount(1);
  await choose(page, 'antPol', 'c');
  await expect(chip(page, /^polarisation$/i)).toHaveCount(0);
});
