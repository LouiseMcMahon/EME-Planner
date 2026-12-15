const { test, expect } = require('@playwright/test');
const { openSandbox } = require('./helpers');
const popover = page => page.locator('.driver-popover');
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('eme-tour-sandbox') || 'null'));

test('a first-time visitor is offered the tour, and skipping it is remembered', async ({ page }) => {
  const errors = await openSandbox(page, 'index.html', { tour: true });
  await expect(popover(page)).toContainText('Welcome to the EME Planner');
  await page.locator('#tourSkip').click();
  await expect(popover(page)).toHaveCount(0);
  expect(await stored(page)).toEqual({ version: 1, outcome: 'skipped' });
  await page.reload();
  await expect(page.locator('#nowGrid')).toContainText('Moon elevation');
  await expect(popover(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the tour button brings the tour back, and walking to the end marks it done', async ({ page }) => {
  const errors = await openSandbox(page);   // tour already seen: nothing pops up by itself
  await expect(popover(page)).toHaveCount(0);
  await page.locator('#tourBtn').click();
  await expect(popover(page)).toContainText('Welcome to the EME Planner');
  await page.locator('.driver-popover-next-btn').click();
  await expect(popover(page)).toContainText('Sites');
  await expect(popover(page)).toContainText('2 of ');
  await page.locator('.driver-popover-prev-btn').click();
  await expect(popover(page)).toContainText('Welcome');
  await page.locator('.driver-popover-next-btn').click();
  for (let i = 0; i < 40 && !(await page.locator('.driver-popover-next-btn').innerText()).includes('Done'); i++) await page.locator('.driver-popover-next-btn').click();
  await expect(popover(page)).toContainText('Where the numbers come from');
  // every step found its element on the page (none was dropped): welcome + all steps
  const total = await page.evaluate(() => window.Tour.STEPS.length + 1);
  await expect(popover(page)).toContainText(total + ' of ' + total);
  for (const st of await page.evaluate(() => window.Tour.STEPS.map(x => x.target))) await expect(page.locator(st)).toHaveCount(1);
  await page.locator('.driver-popover-next-btn').click();
  await expect(popover(page)).toHaveCount(0);
  expect(await stored(page)).toEqual({ version: 1, outcome: 'done' });
  expect(errors).toEqual([]);
});

test('closing the tour part-way counts as skipped', async ({ page }) => {
  await openSandbox(page);
  await page.locator('#tourBtn').click();
  await page.locator('.driver-popover-next-btn').click();
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  expect((await stored(page)).outcome).toBe('skipped');
});

test('a returning user who already has saved planner settings is not interrupted', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('eme-planner-v1-sandbox', JSON.stringify({ lat: 40, lon: -3 })));
  await openSandbox(page, 'index.html', { tour: true });
  await expect(page.locator('#nowGrid')).toContainText('Moon elevation');
  await expect(popover(page)).toHaveCount(0);
  expect(await stored(page)).toBeNull();
});

test('obstruction page: offered to a new user, points to the phone scan, remembered separately', async ({ page }) => {
  const errors = await openSandbox(page, 'obstructions.html', { tour: true });
  await expect(popover(page)).toContainText('Describing your obstructions');
  await expect(popover(page)).toContainText('phone');
  await page.locator('.driver-popover-next-btn').click();
  await expect(popover(page)).toContainText('Your obstruction profile');
  await page.locator('.driver-popover-next-btn').click();
  await expect(popover(page)).toContainText('Start with the phone scan');
  await expect(popover(page).locator('a.tourscan')).toHaveAttribute('href', 'scan.html');
  await page.locator('.driver-popover-prev-btn').click();
  await page.locator('.driver-popover-next-btn').click();
  for (let i = 0; i < 40 && !(await page.locator('.driver-popover-next-btn').innerText()).includes('Done'); i++) await page.locator('.driver-popover-next-btn').click();
  await expect(popover(page)).toContainText('Ready? Scan with your phone');
  await expect(popover(page).locator('a.tourscan')).toBeVisible();
  const total = await page.evaluate(() => window.Tour.OBSTRUCTIONS_STEPS.length + 1);
  await expect(popover(page)).toContainText(total + ' of ' + total);
  await page.locator('.driver-popover-next-btn').click();
  await expect(popover(page)).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('eme-tour-obstructions-sandbox')))).toEqual({ version: 1, outcome: 'done' });
  expect(await stored(page)).toBeNull();   // the planner tour is untouched
  await page.reload();
  await expect(popover(page)).toHaveCount(0);
  await page.locator('#tourBtn').click();
  await expect(popover(page)).toContainText('Describing your obstructions');
  await page.locator('#tourSkip').click();
  await expect(popover(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('obstruction page: someone who already has obstructions drawn is not interrupted', async ({ page }) => {
  await page.addInitScript(() => { const el = new Array(72).fill(0); el[10] = 20; localStorage.setItem('eme-planner-v1-sandbox', JSON.stringify({ lat: 52, lon: -1, horizon: { bin: 5, el } })); });
  await openSandbox(page, 'obstructions.html', { tour: true });
  await expect(page.locator('#tySummary')).toContainText('Obstructed directions');
  await expect(popover(page)).toHaveCount(0);
});
