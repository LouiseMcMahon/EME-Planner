// Bundles each Lambda entry (server/lambda-*.js) into one file with esbuild: dist/lambda/<name>/index.js. The AWS SDK v3 comes with the Lambda
// runtime, so it stays outside; the test-only database drivers stay outside too (they are never loaded in AWS). Terraform zips each folder.
//   node tools/build-lambda.js
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'dist', 'lambda');
const ENTRIES = ['api', 'auth', 'iono', 'migrate', 'purge'];
const EXTERNAL = ['@aws-sdk/*', 'pg', 'pg-native', '@electric-sql/pglite', 'drizzle-orm/pglite', 'drizzle-orm/pglite/migrator', 'drizzle-orm/node-postgres', 'drizzle-orm/node-postgres/migrator'];

async function build() {
  const esbuild = require('esbuild');
  fs.rmSync(OUT, { recursive: true, force: true });
  for (const name of ENTRIES) {
    const dir = path.join(OUT, name);
    await esbuild.build({ entryPoints: [path.join(ROOT, 'server', 'lambda-' + name + '.js')], outfile: path.join(dir, 'index.js'), bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: EXTERNAL, minify: false, sourcemap: false, logLevel: 'warning' });
    // the migrations are read from disk at run time
    if (name === 'migrate') fs.cpSync(path.join(ROOT, 'server', 'db', 'migrations'), path.join(dir, 'migrations'), { recursive: true });
  }
  console.log('Built ' + ENTRIES.length + ' Lambda bundles in dist/lambda');
}
if (require.main === module) build().catch(e => { console.error(e.message); process.exit(1); });
module.exports = { ENTRIES, EXTERNAL };
