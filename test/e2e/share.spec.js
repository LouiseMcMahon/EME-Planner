const { test, expect, flow, openSandbox, fill, choose, noBadText } = require('./helpers');
// Sharing a sked page: the signed-in owner makes a link (share.html), and anyone who opens it (sked.html) sees when both can use the Moon.
// These run against the fake hosted backend (guest and signed-in projects). The real server, signed in with its test token, is in token.spec.js.

const CODE = 'Hq3sKd9Vw2Lm0PzXa7BcNe';
const OWNER = { lat: 51.5123, lon: -0.1234, freq: 144, horizon: { bin: 5, el: new Array(72).fill(3) }, margin: 1, minEl: 0, maxLoss: 3, season: 'auto',
  ants: { 144: { gain: 14, pw: 500, nf: 0.5, beam: 30 }, 432: { gain: 18, pw: 100, beam: 20 } }, sites: [{ id: 'garden', name: 'My secret garden', lat: 51.5123, lon: -0.1234, horizon: { bin: 5, el: new Array(72).fill(3) } }] };

// A link somebody else made, for the visitor tests: the code to open.
function makeLink(backend, label, bands = [144, 432]) {
  backend.sharing.owner = OWNER; backend.sharing.share = { code: CODE, label, bands, createdAt: 'a', updatedAt: '2026-12-15T10:00:00.000Z' };
  return CODE;
}
const visit = (page, code) => openSandbox(page, 'sked.html', { query: 'c=' + code });
const rows = page => page.locator('tr.skwin');

test('the owner makes a link, updates it without changing the link, and copies it', flow('share.owner@signedIn'), async ({ page, backend, mode, context }) => {
  test.skip(mode !== 'signed-in');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  backend.setState({ rev: 1, updatedAt: 'x', data: OWNER });
  const errors = await openSandbox(page, 'share.html');
  await expect(page.locator('#shForm')).toBeVisible();
  await expect(page.locator('#shShows')).toContainText('not your exact position');
  await expect(page.locator('#shBands input')).toHaveCount(15);
  await expect(page.locator('#shBands input:checked')).toHaveCount(2);        // the two bands with antenna figures
  await expect(page.locator('#shLinkRow')).toBeHidden();
  await expect(page.locator('#shStop')).toBeHidden();
  await expect(page.locator('#shSave')).toHaveText('Create link');
  await fill(page, 'shLabel', 'M7NHD');
  await page.locator('#shSave').click();
  await expect(page.locator('#shMsg')).toContainText('Saved.');
  await expect(page.locator('#shLink')).toHaveValue(/\/index\.html\?c=[A-Za-z0-9_-]{22}$/);
  await expect(page.locator('#shSave')).toHaveText('Update link');
  const link = await page.locator('#shLink').inputValue();
  const seen = () => backend.sharing.share;
  expect(seen()).toMatchObject({ label: 'M7NHD', bands: [144, 432] });
  // changing what is shown keeps the same link
  await fill(page, 'shLabel', 'Garden');
  await page.locator('#shBands input[data-f="432"]').uncheck();
  await page.locator('#shSave').click();
  await expect.poll(() => seen().label).toBe('Garden');
  expect(seen().bands).toEqual([144]);
  expect(await page.locator('#shLink').inputValue()).toBe(link);
  // the copy button puts the link on the clipboard
  await page.locator('#shCopy').click();
  await expect(page.locator('#shMsg')).toContainText('Link copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('the owner needs at least one band, and stopping sharing asks first and then ends the link', flow('share.owner@signedIn'), async ({ page, backend, mode }) => {
  test.skip(mode !== 'signed-in');
  backend.setState({ rev: 1, updatedAt: 'x', data: OWNER });
  const errors = await openSandbox(page, 'share.html');
  await fill(page, 'shLabel', 'M7NHD');
  await page.locator('#shSave').click();
  await expect(page.locator('#shLinkRow')).toBeVisible();
  const seen = () => backend.sharing.share;
  // a link needs a band
  await page.locator('#shBands input[data-f="144"]').uncheck(); await page.locator('#shBands input[data-f="432"]').uncheck();
  await page.locator('#shSave').click();
  await expect(page.locator('#shMsg')).toHaveText('Tick at least one band.');
  await page.locator('#shBands input[data-f="144"]').check();
  // stopping asks first; saying no keeps it, yes ends it
  page.once('dialog', d => d.dismiss());
  await page.locator('#shStop').click();
  await expect(page.locator('#shLinkRow')).toBeVisible();
  page.once('dialog', d => d.accept());
  await page.locator('#shStop').click();
  await expect(page.locator('#shMsg')).toContainText('Sharing stopped.');
  await expect(page.locator('#shLinkRow')).toBeHidden();
  await expect(page.locator('#shSave')).toHaveText('Create link');
  expect(seen()).toBeNull();
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('someone who is not signed in is asked to sign in before they can make a link', flow('share.signInRequired@signedOut'), async ({ page, mode }) => {
  test.skip(mode === 'signed-in');
  const errors = await openSandbox(page, 'share.html');
  await expect(page.locator('#shNeedSignin')).toContainText('Sign in to share a sked page.');
  await expect(page.locator('#shForm')).toBeHidden();
  expect(errors).toEqual([]);
});

const typeStation = async page => {
  await fill(page, 'gLoc', 'FN31pr'); await fill(page, 'gMinEl', 5); await fill(page, 'gBeam', 15); await fill(page, 'gGain', 20); await fill(page, 'gPw', 100);
  await fill(page, 'gTxLoss', 0.5); await fill(page, 'gRxLoss', 0.3); await fill(page, 'gNf', 0.4);
};

test('a visitor types in their own station and radio and gets the best windows, ranked', flow('sked.visitorForm'), async ({ page, backend, mode }) => {
  test.skip(mode === 'local');
  const code = makeLink(backend, '<b>Jo</b> M7NHD');
  const errors = await visit(page, code);
  // who it is: the name as text (markup in it is not markup), the 6-character locator, the bands, and what is and is not shared
  await expect(page.locator('#skWho')).toHaveText('<b>Jo</b> M7NHD · locator IO91wm · 2 m (144 MHz), 70 cm (432 MHz)');
  await expect(page.locator('#skWhoHint')).toContainText('not an exact position');
  await expect(page.locator('#skYouForm')).toBeVisible();
  await expect(page.locator('#skYouSaved')).toBeHidden();
  await expect(page.locator('#skYouErr')).toContainText('Enter your locator');
  await expect(page.locator('#skBand option')).toHaveCount(2);
  await expect(page.locator('#skDays')).toHaveValue('14');
  await expect(page.locator('#skMode')).toHaveValue('jt65a');
  await expect(page.locator('#skFormHint')).toContainText('stay in this browser');
  await typeStation(page);
  await expect(rows(page)).toHaveCount(8);
  await expect(rows(page).first()).toContainText('UTC');
  await expect(page.locator('tr.skverdict').first()).toContainText('you hear them');
  await expect(page.locator('#skYouErr')).toHaveText('');
  await expect(page.locator('#skRes b')).toHaveCount(0);                    // the name cannot add markup
  await expect(page.locator('#skRes')).toContainText('windows in all; the best 8 are listed');
  // the options change the answer
  await choose(page, 'skTz', 'local');
  await expect(rows(page).first()).toContainText('local');
  await choose(page, 'skBand', 432);
  await expect(rows(page).first()).toBeVisible();
  await choose(page, 'skMode', 'cw'); await choose(page, 'skDays', 7);
  await expect(page.locator('tr.skverdict').first()).toContainText(/in CW/);
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('a visitor can copy the windows as a message, is told what is wrong with an entry, and finds their answers kept', flow('sked.visitorForm'), async ({ page, backend, context, mode }) => {
  test.skip(mode === 'local');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = await visit(page, makeLink(backend, 'M7NHD'));
  await typeStation(page);
  await expect(rows(page)).toHaveCount(8);
  await choose(page, 'skBand', 432); await choose(page, 'skDays', 7);
  await expect(rows(page).first()).toBeVisible();
  await page.locator('#skCopy').click();
  await expect(page.locator('#skCopyMsg')).toHaveText('Copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Moon windows for a sked with M7NHD on 70 cm \(432 MHz\), 7 days from [^:]*:\r?\n1\. .* UTC/);
  // bad input says what is wrong and shows no windows
  await fill(page, 'gGain', 95);
  await expect(page.locator('#skYouErr')).toContainText('Antenna gain (dBi) must be between -10 and 80.');
  await expect(rows(page)).toHaveCount(0);
  await fill(page, 'gGain', 20);
  await expect(rows(page).first()).toBeVisible();
  // the answers are kept in this browser for next time
  await page.reload();
  await expect(page.locator('#gLoc')).toHaveValue('FN31pr');
  await expect(page.locator('#gGain')).toHaveValue('20');
  await expect(rows(page).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('a visitor who is signed in is not asked for anything: their saved station and radio are used', flow('sked.visitorSaved@signedIn'), async ({ page, backend, mode }) => {
  test.skip(mode !== 'signed-in');
  const code = makeLink(backend, 'M7NHD');
  backend.setState({ rev: 1, updatedAt: 'x', data: { lat: 41.7292, lon: -72.7083, freq: 144, horizon: { bin: 5, el: new Array(72).fill(0) }, ants: { 144: { gain: 20, pw: 100, nf: 0.4, beam: 15 } } } });
  const errors = await visit(page, code);
  await expect(page.locator('#skYouSaved')).toContainText('Using your saved station: locator FN31pr, with your 2 m (144 MHz) antenna and radio figures.');
  await expect(page.locator('#skYouForm')).toBeHidden();
  await expect(rows(page)).toHaveCount(8);
  await choose(page, 'skBand', 432);
  await expect(page.locator('#skYouSaved')).toContainText('You have no antenna figures saved for 70 cm (432 MHz)');
  await expect(rows(page).first()).toBeVisible();
  await expect(page.locator('tr.skverdict').first()).toContainText('Enter your antenna gain and power');
  await noBadText(page);
  expect(errors).toEqual([]);
});

test('a link that does not work, or has been stopped, says so', flow('sked.badLink'), async ({ page, backend, mode }) => {
  test.skip(mode === 'local');
  const code = makeLink(backend, 'M7NHD');
  backend.sharing.share = null;
  let errors = await visit(page, code);
  await expect(page.locator('#skStatus')).toContainText('This link is not active.');
  await expect(page.locator('#skMain')).toBeHidden();
  errors = errors.concat(await openSandbox(page, 'sked.html'));
  await expect(page.locator('#skStatus')).toContainText('opens from a link that someone sends you');
  expect(errors.filter(e => !/api\/shared|status of 404/.test(e))).toEqual([]);
});

test('a shared link opens the planner with their station as the DX station, seen through their own obstructions', flow('sked.plannerJoin'), async ({ page, backend, mode }) => {
  test.skip(mode === 'local');
  const code = makeLink(backend, 'M7NHD');
  const errors = await openSandbox(page, 'index.html', { query: 'c=' + code });
  await expect(page.locator('#sharedBar')).toContainText('M7NHD shared their station');
  await expect(page.locator('#mutualName')).toHaveText('M7NHD');
  expect(page.url()).not.toContain('c=');
  const seen = await page.evaluate(() => { const s = window.__eme.samples; return { mutual: s.filter(x => x.mutual).length, withLoss: s.every(x => x.dxEl !== undefined) }; });
  expect(seen.mutual).toBeGreaterThan(0);
  expect(seen.withLoss).toBe(true);
  // a stopped link says so and adds nothing
  backend.sharing.share = null;
  await openSandbox(page, 'index.html', { query: 'c=' + code });
  await expect(page.locator('#sharedBar')).toContainText('did not work');
  expect(errors.filter(e => !/api\/shared|status of 404/.test(e))).toEqual([]);
});

test('the DX stations card on the planner links to the share page', async ({ page }) => {
  await openSandbox(page, 'index.html');
  await page.locator('#dxShareLink').click();
  await expect(page).toHaveURL(/share\.html/);
});
