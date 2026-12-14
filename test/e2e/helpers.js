const { expect } = require('@playwright/test');
// Opens a page in sandbox mode and collects console errors and uncaught exceptions so a test can assert there were none.
async function openSandbox(page, file, opts) {
  // The first-run tour would cover the page, so tests mark it as already seen (the tour spec passes { tour: true } to see it).
  if (!(opts && opts.tour)) await page.addInitScript(() => { try { for (const k of ['eme-tour-sandbox', 'eme-tour-obstructions-sandbox']) localStorage.setItem(k, JSON.stringify({ version: 1, outcome: 'skipped' })); } catch (e) { /* ignore */ } });
  const errors = []; page.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(m.text()); }); page.on('response', r => { if (r.status() === 404) errors.push('404 ' + r.url()); }); page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/' + (file || 'index.html') + '?sandbox=1');
  return errors;
}
// Sets a field the way a user would (type, then leave the field so the change event fires).
async function fill(page, id, value) { await page.locator('#' + id).fill(String(value)); await page.locator('#' + id).blur(); }
async function choose(page, id, value) { await page.locator('#' + id).selectOption(String(value)); }
async function scrubTo(page, minutes) { await page.locator('#scrub').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, minutes); }
const noBadText = async page => expect(await page.locator('body').innerText()).not.toMatch(/NaN|undefined|Infinity/);
// Types a published station's figures (test/fixtures.js) into the planner's antenna fields for the band, as a user with that station would.
async function useStation(page, band) {
  const b = require('../fixtures.js').baseStation(band);
  await choose(page, 'band', band);
  for (const [id, v] of [['antGain', b.ant.gain], ['antPw', b.ant.pw], ['antTx', 0], ['antRx', 0], ['antNf', b.ant.nf], ['beam', b.ant.beam]]) await fill(page, id, v);
}
module.exports = { openSandbox, fill, choose, scrubTo, noBadText, useStation };
