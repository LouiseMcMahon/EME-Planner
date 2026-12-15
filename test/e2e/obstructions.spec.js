const { test, expect, flow, openSandbox, fill, choose, noBadText } = require('./helpers');
// The obstruction page and the sites page, in the sandbox (own storage): painting, blocks, foliage settings, import/export, site management.

test('obstruction page: paint, add a block, set foliage depth', flow('obstructions.edit'), async ({ page }) => {
  const errors = await openSandbox(page, 'obstructions.html');
  await expect(page.locator('#who')).toContainText('working profile');
  await expect(page.locator('#tySummary')).toContainText('Obstructed directions: 0° solid, 0° deciduous foliage, 0° evergreen foliage');
  await expect(page.locator('#tyKeys button')).toHaveCount(4);
  await expect(page.locator('#tyKeys button[data-type="keep"]')).toHaveAttribute('aria-pressed', 'true');
  // paint with the mouse on the chart: a drag raises the profile and the readout follows the pointer
  const box = await page.locator('#hz').boundingBox();
  await page.locator('#tyKeys button[data-type="1"]').click();
  await expect(page.locator('#tyKeys button[data-type="1"]')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 5 }); await page.mouse.up();
  await expect(page.locator('#hzReadout')).toContainText('obstruction there');
  await expect(page.locator('#tySummary')).toContainText(/[1-9]\d*° deciduous foliage/);
  // a block from 150 to 200 degrees, 25 degrees high, evergreen
  await choose(page, 'blkTy', '2'); await page.locator('#blkAdd').click();
  await expect(page.locator('#tySummary')).toContainText(/[1-9]\d*° evergreen foliage/);
  // foliage depth settings feed the loss readout
  await fill(page, 'lossDepth', '6');
  await expect(page.locator('#depthSel')).toHaveValue('custom');
  await expect(page.locator('#lossNow')).toContainText('At 144 MHz: bare');
  await choose(page, 'depthSel', '4');
  await expect(page.locator('#lossDepth')).toHaveValue('4');
  await page.locator('#lossReset').click();
  await expect(page.locator('#lossNow')).toContainText('dB (set on the planner).');
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('obstruction page: export, clear, import the same file back, and refuse a bad file', flow('obstructions.importExport'), async ({ page }) => {
  const errors = await openSandbox(page, 'obstructions.html');
  await choose(page, 'blkTy', '2'); await page.locator('#blkAdd').click();
  await expect(page.locator('#tySummary')).toContainText(/[1-9]\d*° evergreen foliage/);
  const download = page.waitForEvent('download');
  await page.locator('#hzExport').click();
  const file = await download, path = await file.path(), fs = require('fs'), exported = JSON.parse(fs.readFileSync(path, 'utf8'));
  expect(exported.el.length).toBeGreaterThan(0); expect(Math.max(...exported.el)).toBeGreaterThanOrEqual(25);
  page.once('dialog', d => d.accept());
  await page.locator('#hzFlat').click();
  await expect(page.locator('#tySummary')).toContainText('Obstructed directions: 0° solid');
  await page.locator('#hzFile').setInputFiles(path);
  await expect(page.locator('#tySummary')).toContainText(/[1-9]\d*° evergreen foliage/);
  // a file that is not a profile is refused with a message
  let msg = ''; page.once('dialog', d => { msg = d.message(); d.accept(); });
  await page.locator('#hzFile').setInputFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('not a profile') });
  await expect.poll(() => msg).toContain('Could not read that file');
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('obstruction page: panorama and saved-profile dialogs open without a backend', flow('obstructions.dialogs'), async ({ page }) => {
  const errors = await openSandbox(page, 'obstructions.html');
  await page.locator('#photoBtn').click();
  await expect(page.locator('#photoDlg')).toBeVisible();
  await page.locator('#phCancel').click();
  await page.locator('#profBtn').click();
  await expect(page.locator('#profDlg')).toBeVisible();
  await page.locator('#profClose').click();
  await expect(page.locator('#profDlg')).toBeHidden();
  expect(errors).toEqual([]);
});

test('obstruction page: a solid base under deciduous foliage, from the form and by painting', flow('obstructions.foliageBase'), async ({ page }) => {
  const errors = await openSandbox(page, 'obstructions.html');
  // deciduous foliage up to 40 degrees standing on a solid base up to 15 degrees, azimuth 150 to 200
  await fill(page, 'blkEl', '40'); await fill(page, 'blkBase', '15'); await choose(page, 'blkTy', '1'); await page.locator('#blkAdd').click();
  await expect(page.locator('#tySummary')).toContainText(/[1-9]\d*° deciduous foliage/);
  await expect(page.locator('#tySummary')).toContainText(/[1-9]\d*° have a solid base under the obstruction/);
  // the readout names the base when the pointer is over it
  await page.locator('#hz').scrollIntoViewIfNeeded();
  const box = await page.locator('#hz').boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10); await page.mouse.move(box.x + 34 + (box.width - 42) * (175 / 360), box.y + box.height * 0.5, { steps: 3 });
  await expect(page.locator('#hzReadout')).toContainText('solid up to 15°');
  // paint a solid base with the mouse over a bare stretch: it appears in the summary
  await choose(page, 'paintLayer', 'base');
  // with the base chosen the type keys are greyed out, solid shows as the type, and the tooltip says why
  for (const t of ['keep', '0', '1', '2']) await expect(page.locator('#tyKeys button[data-type="' + t + '"]')).toBeDisabled();
  await expect(page.locator('#tyKeys button[data-type="0"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tyKeys button[data-type="1"]')).toHaveAttribute('title', /always solid/);
  await page.mouse.move(box.x + 34 + (box.width - 42) * 0.8, box.y + box.height * 0.6);
  await page.mouse.down(); await page.mouse.move(box.x + 34 + (box.width - 42) * 0.85, box.y + box.height * 0.6, { steps: 4 }); await page.mouse.up();
  await expect(page.locator('#tySummary')).toContainText('solid base');
  expect(errors).toEqual([]);
});

test('sites page: "Edit obstruction map" makes the site active and opens the obstruction editor', flow('sites.editMap'), async ({ page }) => {
  const errors = await openSandbox(page, 'sites.html');
  await fill(page, 'nName', 'Garden'); await fill(page, 'nLoc', 'IO82xj'); await page.locator('#nAdd').click();
  await fill(page, 'nName', 'Field'); await fill(page, 'nLoc', 'IO83aa'); await page.locator('#nAdd').click();
  await expect(page.locator('.site')).toHaveCount(2);
  await page.locator('.site').nth(1).locator('[data-act="edit"]').click();
  await expect(page).toHaveURL(/obstructions\.html/);
  await expect(page.locator('body')).toContainText('Editing the obstructions of site Field');
  expect(errors).toEqual([]);
});

test('sites page: add, rename, relocate, duplicate, make active, delete', flow('sites.manage'), async ({ page }) => {
  const errors = await openSandbox(page, 'sites.html');
  await fill(page, 'nName', 'Garden'); await fill(page, 'nLoc', 'IO82xj');
  await page.locator('#nAdd').click();
  await expect(page.locator('.site')).toHaveCount(1);
  await fill(page, 'nName', ''); await page.locator('#nAdd').click();
  await expect(page.locator('#nErr')).toContainText('Give the site a name.');
  await fill(page, 'nName', 'Bad'); await fill(page, 'nLoc', 'nonsense'); await page.locator('#nAdd').click();
  await expect(page.locator('#nErr')).toContainText('Enter a locator');
  await expect(page.locator('.site')).toHaveCount(1);
  const card = page.locator('.site').first();
  await card.locator('[data-f="name"]').fill('Back garden'); await card.locator('[data-f="name"]').blur();
  await expect(page.locator('.site input[data-f="name"]').first()).toHaveValue('Back garden');
  await card.locator('[data-f="loc"]').fill('not a place'); await card.locator('[data-f="loc"]').blur();
  await expect(card.locator('[data-err]')).toContainText('Not a valid locator');
  await card.locator('[data-act="dup"]').click();
  await expect(page.locator('.site')).toHaveCount(2);
  await page.locator('.site').nth(1).locator('[data-act="use"]').click();
  await expect(page.locator('#toast')).toContainText('Active site');
  page.once('dialog', d => d.accept());
  await page.locator('.site').nth(1).locator('[data-act="del"]').click();
  await expect(page.locator('.site')).toHaveCount(1);
  await noBadText(page);
  expect(errors).toEqual([]);
});
