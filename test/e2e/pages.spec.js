const { test, expect, flow, openSandbox, fill, noBadText } = require('./helpers');
// Pages on their own: the all-bands table page, and the sandbox banner's reset button.

test('all bands page: edit a band in the table and it is saved for the planner', flow('bands.page'), async ({ page }) => {
  const errors = await openSandbox(page, 'bands.html');
  const gain = page.locator('input[data-f="432"][data-k="gain"]');
  await gain.fill('29.5'); await gain.blur();
  await expect(gain).toHaveValue('29.5');
  await noBadText(page);
  // saved where the planner reads it (stay on this page: coverage of a page is lost when the test navigates away)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('eme-planner-v1-sandbox')) ).toContain('29.5');
  expect(errors).toEqual([]);
});

test('sandbox banner: reset wipes the sandbox only after you confirm', flow('sandbox.reset'), async ({ page }) => {
  const errors = await openSandbox(page, 'sites.html');
  await expect(page.locator('#sandboxBar')).toContainText('SANDBOX');
  await fill(page, 'nName', 'Garden'); await fill(page, 'nLoc', 'IO82xj'); await page.locator('#nAdd').click();
  await expect(page.locator('.site')).toHaveCount(1);
  // saying no keeps everything
  page.once('dialog', d => d.dismiss());
  await page.locator('#sbReset').click();
  await expect(page.locator('.site')).toHaveCount(1);
  // saying yes clears the sandbox's saved settings and reloads the page
  page.once('dialog', d => d.accept());
  await Promise.all([page.waitForEvent('load'), page.locator('#sbReset').click()]);
  await expect(page.locator('.site')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('eme-planner-v1-sandbox'))).toBeNull();
  expect(errors).toEqual([]);
});
