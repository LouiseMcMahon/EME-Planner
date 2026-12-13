// Mutation testing with Stryker. Requirement: ZERO surviving mutants in every module listed in MODULES.
// Each module is mutated on its own and checked only against the test files that cover it (fast, and no cross-talk).
//   node tools/mutate.js                 all modules
//   node tools/mutate.js js/wmm.js       one module
// Exit code 1 if any mutant survives or times out undetected (Stryker "break" threshold 100).
// A mutant that truly cannot be detected (equivalent mutant) must be excluded in the source with
//   // Stryker disable next-line <mutator>: <why it is equivalent>
// and the reason is reviewed like any other change. Never lower the threshold.
const path = require('path'), fs = require('fs'), root = path.join(__dirname, '..');
const CFG = require('./mutation-modules.json'), MODULES = CFG.modules;
// Nothing may be skipped silently: every js/*.js file must be under mutation testing, or on the "pending" list (work still to do),
// or "notExecutable" (data tables only), or on tools/dom-modules.json (page code: its logic must move into a module that can be tested).
// The pending list and the page-code list may only shrink.
const fsx = require('fs'), DOM = require('./dom-modules.json').modules, known = new Set(Object.keys(MODULES).concat(CFG.pending, CFG.notExecutable, DOM));
const misplaced = Object.keys(MODULES).concat(CFG.pending).filter(m => DOM.includes(m));
if (misplaced.length) { console.error('These touch the page (tools/dom-modules.json) so they cannot be mutation tested; move their logic out first: ' + misplaced.join(', ')); process.exit(1); }
const missing = fsx.readdirSync(path.join(__dirname, '..', 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f).filter(f => !known.has(f));
if (missing.length) { console.error('Not under mutation testing and not on the pending list: ' + missing.join(', ')); process.exit(1); }
if (CFG.pending.length) console.log('Pending (not yet mutation tested): ' + CFG.pending.join(', '));
const args = process.argv.slice(2), useCommand = args.includes('--command'), force = args.includes('--force'), only = args.filter(a => !a.startsWith('--'));
const jobs = Number((args.find(a => a.startsWith('--jobs=')) || '--jobs=4').slice(7)) || 4;
const { spawn } = require('child_process'), crypto = require('crypto');
const REPORTS = path.join(root, 'reports', 'mutation'), PASSED = path.join(REPORTS, 'passed.json');
const passed = fs.existsSync(PASSED) ? JSON.parse(fs.readFileSync(PASSED, 'utf8')) : {};

// Everything a module's result depends on: the module, its tests, every file they name as './x.js' or '../js/x.js' (followed
// recursively), the data files under test/data, the snapshots, the runner and the Stryker settings. If none changed, the last clean
// result still holds.
function closure(files) {
  const seen = new Set(), todo = files.slice();
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f) || !fs.existsSync(path.join(root, f))) continue;
    seen.add(f);
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of text.matchAll(/['"](\.{1,2}\/[\w./-]+\.js)['"]/g)) todo.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])));
  }
  return [...seen].sort();
}
function fingerprint(file, tests) {
  const h = crypto.createHash('sha256'), data = fs.readdirSync(path.join(root, 'test', 'data')).sort().map(f => 'test/data/' + f);
  const extra = ['test/snapshots.json', 'stryker.base.json', 'tools/stryker-snap-runner.mjs', 'tools/mutate.js'];
  for (const f of closure([file].concat(tests)).concat(data, extra)) h.update(f + '\n' + fs.readFileSync(path.join(root, f)) + '\n');
  return h.update(JSON.stringify([tests, useCommand])).digest('hex').slice(0, 16);
}

// Mutates one module in its own Stryker process, config file, temp folder and report, so that several can run at once.
// Stryker test-runner processes for a module: the slowest ones (by their last clean run) get more, so they do not end up running alone.
const workersFor = file => (((passed[file] || {}).secs || 0) > 900 ? 8 : 4);
function runModule(file, tests) {
  const tag = path.basename(file, '.js'), cfgFile = path.join(root, '.stryker-run-' + tag + '.json');
  const base = JSON.parse(fs.readFileSync(path.join(root, 'stryker.base.json'), 'utf8')), t0 = Date.now();
  // Default: tools/stryker-snap-runner.mjs (tests run in the worker process, with per-test coverage).
  const runner = useCommand ? { commandRunner: { command: tests.map(t => 'node ' + t).join(' && ') } }
    : { testRunner: 'snap', coverageAnalysis: 'perTest', plugins: [path.join(root, 'tools', 'stryker-snap-runner.mjs')] };
  const cfg = Object.assign(base, { mutate: [file], concurrency: workersFor(file), tempDirName: '.stryker-tmp-' + tag, jsonReporter: { fileName: 'reports/mutation/' + tag + '.json' } }, runner);
  delete cfg.$schema; fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 1));
  return new Promise(resolve => {
    const out = [], p = spawn(process.execPath, [path.join(root, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js'), 'run', cfgFile],
      { cwd: root, env: Object.assign({}, process.env, { SNAP_RUNNER_TESTS: JSON.stringify(tests) }) });
    p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => out.push(d));
    p.on('close', code => {
      fs.rmSync(cfgFile, { force: true }); fs.rmSync(path.join(root, '.stryker-tmp-' + tag), { recursive: true, force: true });
      resolve({ file, ok: code === 0, secs: Math.round((Date.now() - t0) / 1000), output: Buffer.concat(out).toString() });
    });
  });
}

// Which modules have to run, slowest first (from the last clean run's time; modules never run before go first of all).
function plan() {
  const todo = [], skipped = [];
  for (const [file, tests] of Object.entries(MODULES)) {
    if (only.length && !only.includes(file)) continue;
    const fp = fingerprint(file, tests);
    if (!force && passed[file] && passed[file].fp === fp) skipped.push(file); else todo.push({ file, tests, fp });
  }
  todo.sort((a, b) => ((passed[b.file] || {}).secs || 1e9) - ((passed[a.file] || {}).secs || 1e9));
  return { todo, skipped };
}

async function main() {
  fs.mkdirSync(REPORTS, { recursive: true });
  const { todo, skipped } = plan();
  if (skipped.length) console.log('Unchanged since their last clean run (skipped; --force to run them): ' + skipped.join(', '));
  let bad = 0, next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const { file, tests, fp } = todo[next++];
      const r = await runModule(file, tests);
      console.log('\n=== mutated ' + file + ' against ' + tests.join(', ') + ' (' + r.secs + ' s)\n' + r.output);
      if (r.ok) passed[file] = { fp, secs: r.secs }; else { bad++; delete passed[file]; }
      fs.writeFileSync(PASSED, JSON.stringify(passed, null, 1) + '\n');
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, todo.length) }, worker));
  console.log(bad ? '\n' + bad + ' module(s) have surviving mutants' : '\nZero surviving mutants in all listed modules' + (skipped.length ? ' (' + skipped.length + ' unchanged, not rerun)' : ''));
  process.exit(bad ? 1 : 0);
}
main();
