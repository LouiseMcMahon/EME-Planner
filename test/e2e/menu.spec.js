// The header menu on every page: it opens and closes like a menu, and holds the page's links and the account items.
const { test, expect, flow, openSandbox, menuItem } = require('./helpers');

test('menu: opens on click, closes on Escape, on a click elsewhere and on choosing an item', flow('menu.open'), async ({ page }) => {
  const errors = await openSandbox(page);
  const btn = page.locator('#menuBtn'), panel = page.locator('#menuPanel');
  await expect(panel).toBeHidden();
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  await expect(panel).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.locator('a[href="qsomap.html"]')).toBeVisible();
  await expect(panel.locator('a[href="data.html"]')).toBeVisible();
  await expect(page.locator('#tourBtn')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  await page.locator('#clock').click();
  await expect(panel).toBeHidden();
  await btn.click(); await btn.click();                     // the button itself toggles
  await expect(panel).toBeHidden();
  await menuItem(page, 'tourBtn');                          // choosing an item closes the menu
  await expect(panel).toBeHidden();
  expect(errors).toEqual([]);
});

test('menu: the links go to the QSO map and to Data & sources', flow('menu.open'), async ({ page }) => {
  await openSandbox(page);
  await page.locator('#menuBtn').click();
  await page.locator('#menuPanel a[href="data.html"]').click();
  await expect(page).toHaveURL(/data\.html/);
  await openSandbox(page);
  await page.locator('#menuBtn').click();
  await page.locator('#menuPanel a[href="qsomap.html"]').click();
  await expect(page).toHaveURL(/qsomap\.html/);
});

test('menu: a page with no links of its own offers what fits who is signed in', flow('menu.open'), async ({ page, mode }) => {
  await openSandbox(page, 'bands.html');
  const btn = page.locator('#menuBtn');
  if (mode === 'guest') { await btn.click(); await expect(page.locator('#menuSignIn')).toBeVisible(); }
  else if (mode === 'signed-in') { await btn.click(); await expect(page.locator('#menuPanel button')).toHaveText(['Account', 'Sign out']); }
  else { await btn.click(); await expect(page.locator('#menuSignIn')).toHaveText('Sign in to backend'); }   // the local server with no token yet
});
