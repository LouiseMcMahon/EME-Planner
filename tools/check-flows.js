// Fails when the end-to-end tests miss something the code has or the manifest promises. Run after the specs (npm run test:e2e:coverage):
//   1. every flow in tools/e2e-flows.json has a PASSING test for each sign-in state it lists, and no test cites a flow that is not listed;
//   2. every button, input, select or form in the pages is named in some E2E spec (the rest are listed in tools/e2e-ignore.json, which may only shrink);
//   3. every API route in server/routes.js is named in some test;
//   4. every sync status the app can show (js/authflow.js) was reached by some E2E test.
//   node tools/check-flows.js --init   write tools/e2e-ignore.json from today's gaps (only when the file does not exist yet)
const fs = require('fs'), path = require('path');
const G = require('./lib/flowgate.js');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8'), ls = (d, re) => fs.readdirSync(path.join(root, d)).filter(f => re.test(f)).map(f => (d === '.' ? '' : d + '/') + f);
const ignoreFile = path.join(__dirname, 'e2e-ignore.json');

// What the tests did: flows cited by passing and by all tests (from Playwright's JSON report), and statuses reached (from the coverage fixture).
function results() {
  const report = JSON.parse(read('test-results/report.json')), passed = new Set(), cited = new Set();
  // a skipped or fixme'd test has spec.ok true in Playwright's report, so look at the test itself: expected outcome and a last result of 'passed'
  const proved = t => t.status === 'expected' && t.results.length > 0 && t.results[t.results.length - 1].status === 'passed';
  const walk = s => { (s.specs || []).forEach(sp => sp.tests.forEach(t => t.annotations.filter(a => a.type === 'flow').forEach(a => { const id = G.provedFlow(a.description, t.projectName); if (id) { cited.add(id); if (proved(t)) passed.add(id); } }))); (s.suites || []).forEach(walk); };
  report.suites.forEach(walk);
  const dir = path.join(root, 'test-results', 'e2e-cov'), statuses = new Set();
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).statuses.forEach(s => statuses.add(s));
  return { passed, cited, statuses };
}

function inventory() {
  const ids = new Set(), where = {}; for (const f of [...ls('.', /\.html$/), ...ls('js', /\.js$/)]) G.interactiveIds(read(f)).forEach(i => { ids.add(i); where[i] = f; });
  const e2e = ls('test/e2e', /\.js$/).map(read).join('\n'), allTests = e2e + '\n' + ls('test', /-test\.js$/).map(read).join('\n');
  return { where, controls: G.unmentionedIds(ids, e2e), routes: G.untestedRoutes(G.parseRoutes(read('server/routes.js')), allTests) };
}

const manifest = JSON.parse(read('tools/e2e-flows.json')), inv = inventory();
if (process.argv.includes('--init')) {
  if (fs.existsSync(ignoreFile)) { console.log('tools/e2e-ignore.json exists already: it may only shrink.'); process.exit(1); }
  const note = 'Page controls and routes that existed when the flow check began and have no E2E test yet, by file. Remove an entry when you test it. Never add one: a new control needs a test in the same change.';
  fs.writeFileSync(ignoreFile, JSON.stringify({ note, controls: G.groupByFile(inv.controls, inv.where), routes: inv.routes }, null, 1) + '\n');
  console.log('wrote ' + inv.controls.length + ' controls and ' + inv.routes.length + ' routes'); process.exit(0);
}
const ignore = JSON.parse(fs.readFileSync(ignoreFile, 'utf8')), ignoredControls = G.flattenGroups(ignore.controls), r = results(), problems = [];
const where = id => ' (in ' + inv.where[id] + ')';
G.manifestProblems(manifest).forEach(p => problems.push(p));
G.missingFlows(manifest, r.passed).forEach(m => problems.push('no passing test for flow ' + m));
G.unknownCitations(manifest, r.cited).forEach(c => problems.push('a test cites ' + c + ', which is not in tools/e2e-flows.json'));
G.newGaps(inv.controls, ignoredControls).forEach(i => problems.push('control #' + i + where(i) + ' has no E2E test that names it'));
G.staleIgnores(ignoredControls, inv.controls).forEach(i => problems.push('tools/e2e-ignore.json lists #' + i + ', which is now tested or gone: remove it'));
const parse = G.routeParseProblem(read('server/routes.js')); if (parse) problems.push(parse);
G.newGaps(inv.routes, ignore.routes).forEach(i => problems.push('route ' + i + ' is in no test'));
G.staleIgnores(ignore.routes, inv.routes).forEach(i => problems.push('tools/e2e-ignore.json lists route ' + i + ', which is now tested or gone: remove it'));
G.unreachedStatuses(G.statusKeys(read('js/authflow.js')), r.statuses).forEach(s => problems.push('no E2E test reached the sync status "' + s + '"'));
problems.forEach(p => console.log(p));
const pairs = manifest.flows.reduce((n, f) => n + f.states.length, 0);
console.log(Object.entries(ignore.controls).map(([f, ids]) => '  untested controls still ignored in ' + f + ': ' + ids.length).join('\n'));
console.log(problems.length ? problems.length + ' problem(s).' : 'Flow check passed: ' + pairs + ' flow/state pairs proved, ' + ignoredControls.length + ' untested controls still ignored (listed above, by page), ' + ignore.routes.length + ' untested routes.');
process.exit(problems.length ? 1 : 0);
