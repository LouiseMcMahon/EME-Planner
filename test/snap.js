// Golden-master helper for tests of code whose output is long and exact (canvas drawing calls, generated HTML).
// snap(name, value) compares a hash of the value (numbers rounded to 10 significant digits) with test/snapshots.json.
// To accept a deliberate change:  SNAP_UPDATE=1 node test/<the-test>.js   (and say why in the commit).
// To see what changed: SNAP_DUMP=<folder> writes each value as <name>.txt, so two runs can be compared with a diff tool.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const FILE = path.join(__dirname, 'snapshots.json');
const text = v => JSON.stringify(v, (k, x) => (typeof x === 'number' && isFinite(x) ? +x.toPrecision(10) : x));
// Names are stored per test file (file name + name), so two tests may use the same name.
const ownerOf = file => path.basename(file, '.js').replace(/-snapshot-test$|-test$/, '');
// The value may be given as a function; it is then only worked out when the snapshot is checked. The mutation test runner
// (tools/stryker-snap-runner.js) relies on that: it checks only the snapshots that cover the mutant being tried.
const valueOf = v => (typeof v === 'function' ? v() : v);
module.exports = check => {
  const db = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  const runner = globalThis.__snapRunner;
  const hashOf = t => crypto.createHash('sha256').update(t).digest('hex').slice(0, 16);
  return (shortName, value) => {
    const name = ownerOf(runner ? runner.file : require.main.filename) + ': ' + shortName;
    if (runner) {
      runner.test(shortName, () => { const t = text(valueOf(value)); if (db[name] !== hashOf(t)) throw new Error('snapshot ' + name + ' differs'); });
      return;
    }
    const t = text(valueOf(value)), h = hashOf(t);
    if (process.env.SNAP_DUMP) fs.writeFileSync(path.join(process.env.SNAP_DUMP, name.replace(/[^\w.-]+/g, '_') + '.txt'), t);
    if (process.env.SNAP_UPDATE) {
      const cur = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
      cur[name] = h; fs.writeFileSync(FILE, JSON.stringify(Object.fromEntries(Object.entries(cur).sort()), null, 1) + '\n');
      return;
    }
    check('snapshot ' + name, db[name] === h, t.length + ' characters' + (db[name] ? '' : ' (no snapshot yet: SNAP_UPDATE=1)'));
  };
};
