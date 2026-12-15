const { test, expect, flow, openSandbox, noBadText } = require('./helpers');

test('Data & sources page fills its live numbers and has no errors', flow('data.page'), async ({ page }) => {
  const errors = await openSandbox(page, 'data.html');
  await expect(page.locator('#vTmoon')).toHaveText('230');
  await expect(page.locator('#echoTable tr').first()).toBeVisible();
  await expect(page.locator('#reviewed')).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('every external link on the page is a real URL', flow('data.links'), async ({ page }) => {
  await openSandbox(page, 'data.html');
  const hrefs = await page.locator('a[href^="http"]').evaluateAll(as => as.map(a => a.href));
  expect(hrefs.length).toBeGreaterThan(30);
  for (const h of hrefs) expect(() => new URL(h)).not.toThrow();
});

test('the other pages load without errors', flow('pages.load'), async ({ page }) => {
  for (const f of ['sites.html', 'bands.html', 'obstructions.html', 'scan.html']) {
    const errors = await openSandbox(page, f);
    await expect(page.locator('body')).not.toBeEmpty();
    expect(errors.filter(e => !/getUserMedia|camera|permission|NotAllowed|NotFound|DeviceOrientation/i.test(e)), f).toEqual([]);
  }
});
