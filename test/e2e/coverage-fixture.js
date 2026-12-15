// The two things every E2E test gets without asking (they are mixed into the test in helpers.js, which every spec imports test from):
//  1. the page's JavaScript coverage is recorded (Chromium's V8 coverage) and saved per PASSING test in test-results/e2e-cov/, for tools/e2e-coverage.js;
//  2. the sync statuses that the page reaches are recorded too (the menu button's data-sync attribute, like 'guest'), for tools/check-flows.js.
// A spec says which flow it proves with flow('planner.addStation'): the ids are checked against tools/e2e-flows.json.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { coveredIntervals } = require('../../tools/lib/v8cov.js');
const OUT = path.join(__dirname, '..', '..', 'test-results', 'e2e-cov');

// In the page: tell the test every status the menu button's data-sync takes (it is the one sign of where sign-in has got to).
const WATCH = () => {
  const seen = new Set(), look = () => { const b = document.getElementById('menuBtn'), s = b && b.dataset.sync; if (s && !seen.has(s)) { seen.add(s); window.__emeStatus(s); } };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-sync'] });
  document.addEventListener('DOMContentLoaded', look);
};

const fixtures = {
  _coverage: [async ({ page }, use, testInfo) => {
    const statuses = new Set(), cov = page.coverage;
    await page.exposeFunction('__emeStatus', s => statuses.add(s));
    await page.addInitScript(WATCH);
    if (cov) await cov.startJSCoverage({ resetOnNavigation: false });
    await use();
    if (testInfo.status !== 'passed') return;   // a failed or skipped test proves nothing: leave its coverage out
    const files = [];
    if (cov) for (const e of await cov.stopJSCoverage().catch(() => [])) {
      const m = /^https?:\/\/[^/]+\/(js\/[\w-]+\.js)$/.exec(e.url);
      if (m && e.source) files.push({ file: m[1], length: e.source.length, covered: coveredIntervals(e) });
    }
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, crypto.randomUUID() + '.json'), JSON.stringify({ title: testInfo.titlePath.join(' > '), statuses: [...statuses], files }));
  }, { auto: true }],
};

// flow('a.b', 'c.d@signedIn') -> the details argument for test(title, details, body).
// A bare id ('planner.settings') is proved in whichever sign-in state the Playwright project runs it in (local and guest: signedOut, signed-in: signedIn; see
// tools/check-flows.js); an id with a state ('auth.signOut@signedIn') is proved in that state whatever project runs it.
const flow = (...ids) => ({ annotation: ids.map(description => ({ type: 'flow', description })) });
module.exports = { fixtures, flow };
