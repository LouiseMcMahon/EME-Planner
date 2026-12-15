// Every page loads signed in (against the fake hosted backend in helpers.js; nothing leaves the machine). The feature specs (planner, obstructions, scan) already
// run signed in through the 'signed-in' project in playwright.config.js, so this only adds the pages those specs do not open.
const { test, expect, flow, openSandbox, hosted } = require('./helpers');
const signedIn = { me: [{ signedIn: true, email: 'amy@example.com' }] };

for (const file of ['index.html', 'bands.html', 'qsomap.html', 'sites.html', 'obstructions.html', 'scan.html', 'share.html']) {
  test('signed in: ' + file + ' loads with the menu saying Synced, no guest banner and no errors', flow('pages.load@signedIn'), async ({ page }) => {
    await hosted(page, signedIn);
    const errors = await openSandbox(page, file);
    await expect(page.locator('#menuBtn')).toHaveAttribute('data-sync', 'synced');
    await expect(page.locator('#guestBar')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
