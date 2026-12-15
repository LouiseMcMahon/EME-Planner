// A second check (besides the lint rules in eslint.config.js) that SQL is never built from strings and drivers are loaded in one place only.
// Scans every server, test and tool file, except this one (it names the patterns) and server/db/client.js (the one place allowed to load drivers).
const fs = require('fs'), path = require('path');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const root = path.join(__dirname, '..');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? (e.name === 'migrations' || e.name === 'e2e' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
const files = ['server', 'test', 'tools'].flatMap(d => walk(path.join(root, d))).filter(f => f.endsWith('.js') || f.endsWith('.mjs'))
  .filter(f => path.basename(f) !== 'db-guard-test.js');
const client = path.join(root, 'server', 'db', 'client.js');
const text = f => fs.readFileSync(f, 'utf8');
const hits = re => files.filter(f => f !== client && re.test(text(f))).map(f => path.relative(root, f));

check('scanned the server, tests and tools', files.length > 20 && files.includes(client));
check('no sql.raw anywhere', hits(/\bsql\.raw\s*\(/).length === 0, hits(/\bsql\.raw\s*\(/).join(', '));
check('no .execute() with a string or template (only the sql`` tag)', hits(/\.execute\(\s*['"`]/).length === 0, hits(/\.execute\(\s*['"`]/).join(', '));
check('no database driver loaded outside server/db/client.js', hits(/require\(\s*['"](pg|@aws-sdk\/client-rds-data|@electric-sql\/pglite|drizzle-orm\/(pglite|node-postgres|aws-data-api)[^'"]*)['"]\s*\)/).length === 0,
  hits(/require\(\s*['"](pg|@aws-sdk\/client-rds-data|@electric-sql\/pglite)['"]/).join(', '));
check('the client file does load the drivers (so the check above means something)', /require\('pg'\)/.test(text(client)) && /@aws-sdk\/client-rds-data/.test(text(client)));
check('no migration is applied with drizzle-kit push', !/drizzle-kit push/.test(text(path.join(root, 'package.json'))));
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All database guard tests passed');
