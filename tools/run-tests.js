// Runs every unit test file in test/ (node test/*-test.js and test/test.js). Exit code 1 if any fails.
// Never touches real data: the tests use fixtures and throwaway folders (see CLAUDE.md).
const { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'test');
const files = fs.readdirSync(dir).filter(f => f === 'test.js' || /-test\.js$/.test(f)).sort();
let bad = 0;
for (const f of files) {
  const t0 = Date.now(), r = spawnSync(process.execPath, [path.join(dir, f)], { encoding: 'utf8' });
  const ok = r.status === 0; if (!ok) { bad++; process.stdout.write(r.stdout + r.stderr); }
  console.log((ok ? 'ok   ' : 'FAIL ') + f + '  (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
}
console.log(bad ? bad + ' test file(s) failed' : 'All ' + files.length + ' test files passed');
process.exit(bad ? 1 : 0);
