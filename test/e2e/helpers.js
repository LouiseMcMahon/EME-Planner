const { expect } = require('@playwright/test');
// Opens a page in sandbox mode and collects console errors and uncaught exceptions so a test can assert there were none.
async function openSandbox(page, file) {
  const errors = []; page.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(m.text()); }); page.on('response', r => { if (r.status() === 404) errors.push('404 ' + r.url()); }); page.on('pageerror', e => errors.push(String(e)));
  await page.goto('/' + (file || 'index.html') + '?sandbox=1');
  return errors;
}
// Sets a field the way a user would (type, then leave the field so the change event fires).
async function fill(page, id, value) { await page.locator('#' + id).fill(String(value)); await page.locator('#' + id).blur(); }
async function choose(page, id, value) { await page.locator('#' + id).selectOption(String(value)); }
async function scrubTo(page, minutes) { await page.locator('#scrub').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, minutes); }
const noBadText = async page => expect(await page.locator('body').innerText()).not.toMatch(/NaN|undefined|Infinity/);
module.exports = { openSandbox, fill, choose, scrubTo, noBadText };
