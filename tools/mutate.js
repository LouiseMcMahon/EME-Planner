// Mutation testing with Stryker. Requirement: ZERO surviving mutants in every module listed in MODULES.
// Each module is mutated on its own and checked only against the test files that cover it (fast, and no cross-talk).
//   node tools/mutate.js                 all modules
//   node tools/mutate.js js/wmm.js       one module
// Exit code 1 if any mutant survives or times out undetected (Stryker "break" threshold 100).
// A mutant that truly cannot be detected (equivalent mutant) must be excluded in the source with
//   // Stryker disable next-line <mutator>: <why it is equivalent>
// and the reason is reviewed like any other change. Never lower the threshold.
const { spawnSync } = require('child_process'), path = require('path'), fs = require('fs'), root = path.join(__dirname, '..');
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
const only = process.argv.slice(2);
let bad = 0;
for (const [file, tests] of Object.entries(MODULES)) {
  if (only.length && !only.includes(file)) continue;
  console.log('\n=== mutating ' + file + ' against ' + tests.join(', '));
  const cmd = tests.map(t => 'node ' + t).join(' && ');
  const cfg = Object.assign(JSON.parse(fs.readFileSync(path.join(root, 'stryker.base.json'), 'utf8')), { mutate: [file], commandRunner: { command: cmd } });
  delete cfg.$schema; fs.writeFileSync(path.join(root, '.stryker-run.json'), JSON.stringify(cfg, null, 1));
  const r = spawnSync(process.execPath, [path.join(root, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js'), 'run', '.stryker-run.json'], { stdio: 'inherit', cwd: root });
  if (r.status !== 0) bad++;
}
fs.rmSync(path.join(root, '.stryker-run.json'), { force: true });
console.log(bad ? '\n' + bad + ' module(s) have surviving mutants' : '\nZero surviving mutants in all listed modules');
process.exit(bad ? 1 : 0);
