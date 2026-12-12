// Lint gate (npm run lint). Correctness rules must have no errors. The structure rules (file length, function length, complexity, depth,
// parameters, statements, line length) are a RATCHET: tools/lint-baseline.json records, per file and rule, how far over the limit the code is
// today (the sum of value minus limit over all violations, so splitting a 36-complexity function into pieces of 12 counts as progress).
// The run fails if any file is MORE over a limit than the baseline, or a new file is over at all. Fix things and the numbers drop:
//   node tools/lint-ratchet.js --update     lowers the baseline to the current counts (it refuses to raise it)
const { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), file = path.join(__dirname, 'lint-baseline.json'), STRUCT = /^(complexity|max-)/;
const r = spawnSync(process.execPath, [path.join(root, 'node_modules', 'eslint', 'bin', 'eslint.js'), '.', '-f', 'json'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
const res = JSON.parse(r.stdout), counts = {}; let errors = 0;
for (const f of res) {
  const name = path.relative(root, f.filePath).replace(/\\/g, '/');
  for (const m of f.messages) {
    if (STRUCT.test(m.ruleId || '')) { const nums = (m.message.match(/\d+/g) || []).map(Number), over = Math.max(1, nums[nums.length - 2] - nums[nums.length - 1]); counts[name] = counts[name] || {}; counts[name][m.ruleId] = (counts[name][m.ruleId] || 0) + over; }
    else if (m.severity === 2) { errors++; console.log(name + ':' + m.line + '  ' + m.ruleId + '  ' + m.message); }
  }
}
const base = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
if (process.argv.includes('--update')) {
  const next = {}; for (const [f, rules] of Object.entries(counts)) for (const [k, n] of Object.entries(rules)) { const b = (base[f] || {})[k]; if (b !== undefined && n > b) { console.log('refusing to raise ' + f + ' ' + k + ' from ' + b + ' to ' + n); process.exit(1); } (next[f] = next[f] || {})[k] = n; }
  fs.writeFileSync(file, JSON.stringify(next, null, 1) + '\n'); console.log('baseline written'); process.exit(errors ? 1 : 0);
}
let worse = 0;
for (const [f, rules] of Object.entries(counts)) for (const [k, n] of Object.entries(rules)) { const b = (base[f] || {})[k] || 0; if (n > b) { worse++; console.log('over budget: ' + f + '  ' + k + '  ' + n + ' (baseline ' + b + ')'); } }
const total = Object.values(counts).reduce((a, o) => a + Object.values(o).reduce((x, y) => x + y, 0), 0), allowed = Object.values(base).reduce((a, o) => a + Object.values(o).reduce((x, y) => x + y, 0), 0);
console.log(errors + ' error(s); structure violations ' + total + ' (baseline ' + allowed + ')' + (total < allowed ? ' - run with --update to lower the baseline' : ''));
process.exit(errors || worse ? 1 : 0);
