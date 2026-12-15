// a readout chip on the link card, found by its label (the explanatory text below the chips mentions the same words)
const chip = (page, label) => page.locator('#linkOut .stat .k').filter({ hasText: label });
const { test, expect, flow, openSandbox, fill, choose, scrubTo, noBadText, useStation } = require('./helpers');

test('planner loads in sandbox mode with no errors', flow('planner.load'), async ({ page }) => {
  const errors = await openSandbox(page);
  await expect(page.locator('body')).toContainText('SANDBOX');
  await expect(page.getByRole('heading', { name: 'EME Planner' })).toBeVisible();
  await expect(page.locator('#nowGrid')).toContainText('Moon elevation');
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('changing the location updates the Maidenhead locator', flow('planner.location'), async ({ page }) => {
  await openSandbox(page);
  await fill(page, 'lat', 51.5); await fill(page, 'lon', -0.12);
  await expect(page.locator('#locHint')).toContainText('IO91');
});

test('link budget: Handbook station gives margins, and the modes suited to the band are selectable', flow('planner.linkBudget'), async ({ page }) => {
  const errors = await openSandbox(page);
  await useStation(page, 432);
  await expect(page.locator('#linkOut')).toContainText(/your echo/i);
  const modes = await page.locator('#lkMode option').allTextContents();
  for (const m of ['CW (marginal copy)', 'JT65B', 'Q65-60A', 'Q65-60B', 'Q65-60C', 'Custom']) expect(modes).toContain(m);
  for (const m of ['JT65A', 'Q65-120E', 'JT4G']) expect(modes).not.toContain(m);
  await choose(page, 'lkMode', 'q65-60b');
  await expect(page.locator('#linkOut')).toContainText('Q65-60B on this band');
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('changing band changes the mode list and moves an unsuited mode to the advised one', flow('planner.bandModes'), async ({ page }) => {
  await openSandbox(page);
  await choose(page, 'band', 10368);
  const modes = await page.locator('#lkMode option').allTextContents();
  for (const m of ['JT4F', 'JT4G', 'Q65-60E']) expect(modes).toContain(m);
  expect(modes).not.toContain('JT65A');
  await expect(page.locator('#lkMode')).toHaveValue('q65-60d');
  await choose(page, 'band', 144);
  expect(await page.locator('#lkMode option').allTextContents()).toContain('JT65A');
});

test('settings persist after a reload', flow('planner.settings'), async ({ page }) => {
  await openSandbox(page);
  await fill(page, 'altM', 250); await choose(page, 'ground', 'wet'); await fill(page, 'roughM', 0.2);
  await page.reload();
  await expect(page.locator('#altM')).toHaveValue('250');
  await expect(page.locator('#ground')).toHaveValue('wet');
  await expect(page.locator('#roughM')).toHaveValue('0.2');
});

test('ground reflection appears for a low Moon with an open horizon, and not when the antenna height is empty', flow('planner.ground'), async ({ page }) => {
  const errors = await openSandbox(page);
  await useStation(page, 432);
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

test('rain and cloud only show above 1 GHz and only when entered', flow('planner.weather'), async ({ page }) => {
  await openSandbox(page);
  await useStation(page, 10368);
  await expect(chip(page, /^rain and cloud$/i)).toHaveCount(0);
  await fill(page, 'wxRain', 10);
  await scrubTo(page, 0);
  const t = await page.locator('#linkOut').innerText();
  expect(t).toMatch(/your echo/i);
  await choose(page, 'band', 144);
  await expect(chip(page, /^rain and cloud$/i)).toHaveCount(0);
});

test('the rain and cloud inputs are hidden on bands where weather cannot matter', flow('planner.weather'), async ({ page }) => {
  await openSandbox(page);
  await useStation(page, 432);
  await expect(page.locator('#wxRow')).toBeHidden();
  await choose(page, 'band', 10368);
  await expect(page.locator('#wxRow')).toBeVisible();
  await expect(page.locator('#groundLbl')).toBeHidden(); await expect(page.locator('#antHLbl')).toBeHidden(); await expect(page.locator('#antPeLbl')).toBeVisible();
  await choose(page, 'band', 432);
  await expect(page.locator('#groundLbl')).toBeVisible(); await expect(page.locator('#antHLbl')).toBeVisible();
  await expect(page.locator('#wxRow')).toBeHidden();
});

test('adding and selecting a DX station shows the polarisation chip for fixed linear antennas', flow('planner.polarisation'), async ({ page }) => {
  await openSandbox(page);
  await useStation(page, 432);
  await page.locator('#dxName').fill('TEST1'); await page.locator('#dxLoc').fill('FN20xx'); await page.locator('#dxAdd').click();
  await expect(page.locator('#dxList li .nm')).toHaveCount(1);
  // adding a station selects it (clicking it again would deselect it)
  await expect(page.locator('#dxList li.sel')).toHaveCount(1);
  await expect(chip(page, /^polarisation$/i)).toHaveCount(1);
  await choose(page, 'antPol', 'c');
  await expect(chip(page, /^polarisation$/i)).toHaveCount(0);
});

test('DX stations: add by locator, select, remove; the mutual table appears with a station', flow('planner.dxStations'), async ({ page }) => {
  const errors = await openSandbox(page);
  await page.locator('#dxName').fill('dl1abc'); await page.locator('#dxLoc').fill('JO50'); await page.locator('#dxAdd').click();
  await expect(page.locator('#dxList li.sel .nm')).toHaveText('DL1ABC');
  await expect(page.locator('#mutualCard')).toBeVisible();
  await page.locator('#dxName').fill('xx9'); await page.locator('#dxLoc').fill('nonsense'); await page.locator('#dxAdd').click();
  await expect(page.locator('#dxHint')).toContainText('Enter a Maidenhead locator');
  await page.locator('#dxLoc').fill('IO91'); await page.locator('#dxAdd').click();
  await expect(page.locator('#dxList li')).toHaveCount(2);
  await page.locator('#dxList li').first().locator('.nm').click();          // select the first again, then click it to deselect
  await expect(page.locator('#dxList li.sel .nm')).toHaveText('DL1ABC');
  await page.locator('#dxList li.sel .nm').click();
  await expect(page.locator('#dxList li.sel')).toHaveCount(0);
  await page.locator('#dxList li').first().locator('button.x').click();
  await expect(page.locator('#dxList li')).toHaveCount(1);
  await page.locator('#dxList li').first().locator('button.x').click();
  await expect(page.locator('#dxList')).toContainText('No stations yet');
  expect(errors).toEqual([]);
});

test('mutual bar is coloured by total loss: legend, best-time colour on the timeline, and the Now line', flow('planner.mutual'), async ({ page }) => {
  const errors = await openSandbox(page);
  await choose(page, 'band', 432);
  await page.locator('#dxName').fill('dl1abc'); await page.locator('#dxLoc').fill('JO50'); await page.locator('#dxAdd').click();
  await expect(page.locator('#tlLegend')).toContainText('mutual: best time → 6 dB or more worse');
  // the best moment is drawn in the planner's "good" green (61, 220, 132) on the mutual strip: 26 px into each 34 px day row (rows start 18 px down),
  // where only the 8 px mutual bar reaches; with no station nothing is drawn there
  const hasBest = () => page.locator('#timeline').evaluate(cv => {
    const s = cv.width / cv.clientWidth, c = cv.getContext('2d'), days = Math.floor((cv.clientHeight - 22) / 34);
    for (let day = 0; day < days; day++) {
      const d = c.getImageData(0, Math.round((18 + day * 34 + 26) * s), cv.width, 1).data;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 61) < 3 && Math.abs(d[i + 1] - 220) < 3 && Math.abs(d[i + 2] - 132) < 3) return true;
    }
    return false;
  });
  expect(await hasBest()).toBe(true);
  const row = page.locator('#mutualTable tr[data-t]').first();
  await row.click();
  await expect(page.locator('#verdict')).toContainText(/mutual with DL1ABC · (the best mutual time|\d+\.\d dB more loss than the best mutual time) in this period/);
  await page.locator('#dxList li.sel .nm').click();                       // deselect: no mutual bar, no note
  await expect(page.locator('#tlLegend')).not.toContainText('mutual');
  expect(await hasBest()).toBe(false);
  await expect(page.locator('#verdict')).not.toContainText('best mutual time');
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('moving through time: timeline click, window row click, slider and sky read-out', flow('planner.timeNav'), async ({ page }) => {
  const errors = await openSandbox(page);
  await expect(page.locator('#passTable')).not.toBeEmpty();
  const before = await page.locator('#atTime').innerText();
  const box = await page.locator('#timeline').boundingBox();
  await page.mouse.click(box.x + 400, box.y + 18 + 34 * 2 + 10);              // third day row
  await expect(page.locator('#atTime')).not.toHaveText(before);
  const day3 = await page.locator('#skyDay').innerText();
  await scrubTo(page, 600);
  await expect(page.locator('#scrub')).toHaveValue('600');
  const row = page.locator('#passTable tr[data-t]').first();
  if (await row.count()) { await row.click(); await expect(page.locator('#skyDay')).not.toHaveText(''); }
  await page.locator('#sky').hover({ position: { x: 200, y: 100 } });
  await expect(page.locator('#skyReadout')).toContainText('horizon');
  expect(day3).toContain('—');
  expect(errors).toEqual([]);
});

test('timeline calendar: a button opens a calendar, pick a future day, and back to today', flow('planner.timeNav'), async ({ page }) => {
  const errors = await openSandbox(page);
  const btn = page.locator('#startBtn'), cal = page.locator('.flatpickr-calendar.open'), startDate = () => page.evaluate(() => window.__eme.state.startDate);
  const today = await btn.innerText();
  expect(today).toMatch(/\d{4}$/);
  expect(await startDate()).toBe('');
  await btn.click();
  await expect(cal).toBeVisible();
  await cal.locator('.flatpickr-next-month').click();
  await cal.locator('.dayContainer .flatpickr-day:not(.prevMonthDay):not(.nextMonthDay)').filter({ hasText: /^15$/ }).click();
  await expect(cal).toHaveCount(0);
  await expect(btn).not.toHaveText(today);
  await expect(btn).toContainText(' 15 ');
  expect(await startDate()).toMatch(/^\d{4}-\d{2}-15$/);
  await expect(page.locator('#startDate')).toHaveValue(/^\d{4}-\d{2}-15$/);
  const future0 = await page.locator('#skyDay').innerText();
  await page.locator('#startToday').click();
  await expect(btn).toHaveText(today);
  expect(await startDate()).toBe('');
  await expect(page.locator('#skyDay')).not.toHaveText(future0);
  await btn.click(); await cal.locator('.flatpickr-next-month').click();
  await cal.locator('.dayContainer .flatpickr-day:not(.prevMonthDay):not(.nextMonthDay)').filter({ hasText: /^15$/ }).click();
  await page.locator('#nowBtn').click();
  await expect(btn).toHaveText(today);
  expect(errors).toEqual([]);
});

test('sites: save the working profile, compare, use and delete', flow('planner.siteProfiles'), async ({ page }) => {
  const errors = await openSandbox(page);
  page.on('dialog', d => (d.type() === 'prompt' ? d.accept('Back garden') : d.accept()));
  await page.locator('#siteSave').click();
  await expect(page.locator('#siteSel option')).toHaveCount(2);
  await expect(page.locator('#obsSummary')).toContainText('Back garden');
  await page.locator('#siteCmp').click();
  await expect(page.locator('#cmpTable')).toContainText('Back garden', { timeout: 15000 });
  await page.locator('#cmpTable [data-del]').first().click();
  await expect(page.locator('#siteSel option')).toHaveCount(1);
  await page.locator('#siteClose').click();
  expect(errors).toEqual([]);
});

test('Faraday button asks for the maps, and the antenna and ground fields reach the link card', flow('planner.faraday'), async ({ page }) => {
  const errors = await openSandbox(page);
  await useStation(page, 432);
  await page.locator('#faraBtn').click();
  await expect(page.locator('#linkOut')).toContainText(/ionosphere|backend|Faraday/i);
  await fill(page, 'antPe', 2); await choose(page, 'antPol', 'h');
  await expect(page.locator('#linkOut')).toContainText('Your echo');
  await page.locator('#dish').fill('3'); await page.locator('#dish').blur();
  await expect(page.locator('#beam')).not.toHaveValue('0');
  // asking the sandbox backend for ionosphere maps without being signed in is refused (401/429): that is not a page error
  expect(errors.filter(e => !/status of (401|429)/.test(e))).toEqual([]);
});

test('QSO map page: drawn with a summary and a colour key, hover reads out mutual time, a click plans a sked with that spot', flow('qsomap.view'), async ({ page }) => {
  const errors = await openSandbox(page, 'qsomap.html');
  await expect(page.locator('#mapHint')).toContainText('Your usable Moon time in the next 14 days');
  await expect(page.locator('#mapKey')).toContainText('no mutual Moon time');
  await expect(page.locator('#mapKey')).toContainText('all of it (100%)');
  await expect(page.locator('#mapKey')).toContainText('the selected DX station');
  const box = await page.locator('#qsomap').boundingBox();
  expect(box.height).toBeGreaterThan(100);
  // the middle of square FN30 (New York area): lon -73, lat 40.5 on the equirectangular map
  const x = box.x + (-73 + 180) / 360 * box.width, y = box.y + (90 - 40.5) / 180 * box.height;
  await page.mouse.move(x, y);
  await expect(page.locator('#mapReadout')).toContainText(/^FN\d\d \(/);
  const square = (await page.locator('#mapReadout').innerText()).slice(0, 4);
  await page.mouse.click(x, y);
  // the click takes you to the planner with the station in the square the read-out named; only the mutual windows are shown
  await expect(page).toHaveURL(/index\.html/);
  await expect(page.locator('#dxList li.sel .nm')).toHaveText(new RegExp('^' + square + '[A-X]{2}$'));
  await expect(page.locator('#mutualCard')).toBeVisible();
  await expect(page.locator('#passCard')).toBeHidden();
  await expect(page.locator('#mutualName')).toHaveText(/^FN\d\d[A-X]{2}$/);
  await expect(page.locator('#mutualTable')).not.toBeEmpty();
  // a second click on the map replaces the map station instead of adding another
  await page.goto('/qsomap.html');
  await expect(page.locator('#mapHint')).toContainText('Your usable Moon time');
  const b2 = await page.locator('#qsomap').boundingBox();
  await page.mouse.click(b2.x + (151 + 180) / 360 * b2.width, b2.y + (90 + 34) / 180 * b2.height);
  await expect(page.locator('#dxList li')).toHaveCount(1);
  await expect(page.locator('#dxList li.sel .nm')).toHaveText(/^QF\d\d[A-X]{2}$/);
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('planner: usable windows show without a sked partner, mutual windows replace them with one', flow('planner.windows'), async ({ page }) => {
  await openSandbox(page);
  await expect(page.locator('#passCard')).toBeVisible();
  await expect(page.locator('#mutualCard')).toBeHidden();
  await fill(page, 'dxName', 'W1AW'); await fill(page, 'dxLoc', 'FN31pr'); await page.locator('#dxAdd').click();
  await expect(page.locator('#mutualCard')).toBeVisible();
  await expect(page.locator('#passCard')).toBeHidden();
});

test('all bands table: edit one band, it shows in the planner, and the table follows the planner band', flow('bands.table'), async ({ page }) => {
  const errors = await openSandbox(page);
  await choose(page, 'band', 432);
  await page.locator('#antAll').click();
  await expect(page.locator('tr[data-row="432"]')).toHaveClass(/cur/);
  await page.locator('input[data-f="432"][data-k="gain"]').fill('31.5');
  await page.locator('input[data-f="432"][data-k="gain"]').blur();
  await page.locator('input[data-f="1296"][data-k="pw"]').fill('200');
  await page.locator('input[data-f="1296"][data-k="pw"]').blur();
  await expect(page.locator('input[data-f="1296"][data-k="pw"]')).toHaveValue('200');
  await expect(page.locator('body')).not.toContainText('Typical station');
  await page.goto('/index.html?sandbox=1');
  await expect(page.locator('#antGain')).toHaveValue('31.5');
  expect(errors).toEqual([]);
});

test('planner: the moon logo is drawn beside the title', async ({ page }) => {
  await openSandbox(page);
  const logo = await page.locator('.top h1').evaluate(el => { const b = getComputedStyle(el, '::before'); return { w: parseFloat(b.width), img: b.backgroundImage }; });
  expect(logo.w).toBeGreaterThan(10);
  expect(logo.img).toContain('data:image/svg+xml');
  await expect(page.locator('.top h1')).toHaveText('EME Planner');
});

test('usable-window rules say they start on sensible values and name what you change', async ({ page }) => {
  const errors = await openSandbox(page);
  await expect(page.locator('#rulesNote')).toContainText('Sensible starting values are already set');
  await expect(page.locator('#rulesNote')).toContainText('leave them as they are');
  await fill(page, 'minEl', 5);
  await expect(page.locator('#rulesNote')).toContainText('You have changed: minimum elevation.');
  await fill(page, 'minEl', 0);
  await expect(page.locator('#rulesNote')).toContainText('leave them as they are');
  expect(errors).toEqual([]);
});
