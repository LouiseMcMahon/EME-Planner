// How much of the page scripts (the ones in tools/dom-modules.json) the end-to-end tests actually run. A RATCHET, like the lint baseline:
// tools/e2e-coverage-baseline.json holds each file's line coverage; the run fails if any file falls below it, so a PR cannot add page code
// that no test reaches without the number dropping. Logic modules are not measured here: unit and mutation tests cover them.
//   npm run test:e2e:coverage       run the specs (records coverage), then this check
//   node tools/e2e-coverage.js          check test-results/e2e-cov against the baseline and print the lines no test ran
//   node tools/e2e-coverage.js --update raise the baseline to today's numbers (it refuses to lower one)
const fs = require('fs'), path = require('path');
const { unionInto, summarise } = require('./lib/v8cov.js'), { coverageRegressions } = require('./lib/flowgate.js');
const root = path.join(__dirname, '..'), dir = path.join(root, 'test-results', 'e2e-cov'), baseFile = path.join(__dirname, 'e2e-coverage-baseline.json');
const FLOOR = 0, SLACK = 0.5;   // a page script with no baseline yet must at least exist; a new file gets its baseline from --update

function measure() {
  const modules = JSON.parse(fs.readFileSync(path.join(__dirname, 'dom-modules.json'), 'utf8')).modules, hits = {};
  const sources = Object.fromEntries(modules.map(f => [f, fs.readFileSync(path.join(root, f), 'utf8')]));
  for (const f of modules) hits[f] = new Uint8Array(sources[f].length);
  const runs = fs.existsSync(dir) ? fs.readdirSync(dir).filter(x => x.endsWith('.json')) : [];
  for (const r of runs) for (const e of JSON.parse(fs.readFileSync(path.join(dir, r), 'utf8')).files) {
    if (hits[e.file] && hits[e.file].length === e.length) unionInto(hits[e.file], e.covered);
    else if (hits[e.file]) console.log('skipped ' + e.file + ' in one run: the served file is not the file on disk');
  }
  return { runs: runs.length, files: Object.fromEntries(modules.map(f => [f, summarise(sources[f], hits[f])])) };
}

const { runs, files } = measure();
if (!runs) { console.log('No coverage recorded: run the E2E tests first (npm run test:e2e:coverage).'); process.exit(1); }
const now = Object.fromEntries(Object.entries(files).map(([f, s]) => [f, s.pct]));
for (const [f, s] of Object.entries(files)) {
  console.log(f.padEnd(22) + String(s.pct).padStart(5) + '%  (' + s.covered + '/' + s.lines + ' lines)');
  if (s.uncovered.length && process.argv.includes('--gaps')) console.log('   not run: lines ' + s.uncovered.join(', '));
}
const base = fs.existsSync(baseFile) ? JSON.parse(fs.readFileSync(baseFile, 'utf8')) : {};
if (process.argv.includes('--update')) {
  for (const [f, p] of Object.entries(now)) if (Object.hasOwn(base, f) && p < base[f]) { console.log('refusing to lower ' + f + ' from ' + base[f] + ' to ' + p); process.exit(1); }
  fs.writeFileSync(baseFile, JSON.stringify(now, null, 1) + '\n'); console.log('baseline written'); process.exit(0);
}
const bad = coverageRegressions(base, now, FLOOR, SLACK);
bad.forEach(b => console.log('below baseline: ' + b));
console.log(bad.length ? bad.length + ' file(s) lost coverage. Add a test for the page code you changed (run with --gaps to see the lines).' : 'E2E coverage: no file below its baseline.');
process.exit(bad.length ? 1 : 0);
