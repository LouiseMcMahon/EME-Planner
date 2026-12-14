// Infrastructure checks and deploys (Terraform in infra/). See infra/README.md.
//   node tools/infra.js lint              terraform fmt + validate (no AWS access needed), then tflint and checkov when installed
//   node tools/infra.js deploy staging    (on GitHub: .github/workflows/deploy.yml runs this with --ci, signed in by OIDC, no stored keys)
//                                         build the Lambda bundles, terraform apply, run the database migrations, upload the static app,
//                                         invalidate CloudFront (needs AWS_PROFILE and EME_TF_STATE_BUCKET)
// Only the files the local server is allowed to serve are uploaded (server/site-files.js: top-level *.html and *.css, and js/*.js).
'use strict';
const { spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), INFRA = path.join(ROOT, 'infra');
const ROOTS = ['bootstrap', 'envs/staging', 'envs/prod'];

const siteFiles = () => require('../server/site-files.js').siteFiles(ROOT);      // the same rule the local server uses: nothing to add by hand
const has = cmd => spawnSync(cmd, ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' }).status === 0;
function run(cmd, args, opts = {}) {
  console.log('> ' + cmd + ' ' + args.join(' '));
  const r = spawnSync(cmd, args, Object.assign({ stdio: 'inherit', cwd: ROOT }, opts));
  if (r.status !== 0) { console.error(cmd + ' failed (exit ' + r.status + ')'); process.exit(r.status || 1); }
  return r;
}

function lint() {
  if (!has('terraform')) { console.error('Terraform is not installed: see infra/README.md, "Prerequisites".'); process.exit(1); }
  run('terraform', ['fmt', '-check', '-recursive', 'infra']);
  for (const dir of ROOTS) {
    run('terraform', ['-chdir=' + path.join(INFRA, dir), 'init', '-backend=false', '-input=false']);
    run('terraform', ['-chdir=' + path.join(INFRA, dir), 'validate']);
  }
  if (has('tflint')) run('tflint', ['--recursive', '--chdir', INFRA]); else console.log('tflint not installed: skipped');
  if (has('checkov')) run('checkov', ['-d', INFRA, '--quiet', '--framework', 'terraform']); else console.log('checkov not installed: skipped');
  console.log('Infrastructure checks passed');
}

function outputs(dir) {
  const r = spawnSync('terraform', ['-chdir=' + dir, 'output', '-json'], { encoding: 'utf8', cwd: ROOT });
  if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
  return Object.fromEntries(Object.entries(JSON.parse(r.stdout)).map(([k, v]) => [k, v.value]));
}

// Runs the migrate Lambda (database owner) and fails the deploy if it reports anything but { migrated: true }.
function migrate(fn) {
  const file = path.join(os.tmpdir(), 'eme-migrate-' + process.pid + '.json');
  run('aws', ['lambda', 'invoke', '--function-name', fn, '--cli-read-timeout', '330', '--payload', '{}', '--cli-binary-format', 'raw-in-base64-out', file]);
  const result = fs.readFileSync(file, 'utf8'); fs.rmSync(file, { force: true });
  if (!/"migrated":\s*true/.test(result)) { console.error('Migration failed: ' + result); process.exit(1); }
  console.log('Database migrated.');
}

// How this run signs in and applies: on your machine an SSO profile and a confirmation prompt; on GitHub Actions (--ci) the workflow has already
// signed in with OIDC, and the environment's approval rule (prod) is the confirmation. Returns { error } when something is missing.
function deployMode(env, args, environ) {
  if (!['staging', 'prod'].includes(env)) return { error: 'usage: node tools/infra.js deploy staging|prod [--ci]' };
  const ci = args.includes('--ci');
  if (ci && environ.GITHUB_ACTIONS !== 'true') return { error: '--ci is only for GitHub Actions. Run without it on your own machine.' };
  if (!ci && !environ.AWS_PROFILE) return { error: 'Set AWS_PROFILE to an AWS SSO profile first (aws sso login --profile <name>). Long-lived keys are not used.' };
  if (!environ.EME_TF_STATE_BUCKET) return { error: 'Set EME_TF_STATE_BUCKET to the state bucket created by infra/bootstrap.' };
  return { ci, bucket: environ.EME_TF_STATE_BUCKET, applyArgs: ['apply', '-var-file=' + env + '.tfvars'].concat(ci ? ['-auto-approve', '-input=false'] : []) };
}

function deploy(env, args) {
  const mode = deployMode(env, args, process.env);
  if (mode.error) { console.error(mode.error); process.exit(1); }
  const bucket = mode.bucket;
  const dir = path.join(INFRA, 'envs', env);
  run('node', ['tools/build-lambda.js']);
  run('terraform', ['-chdir=' + dir, 'init', '-input=false', '-backend-config=bucket=' + bucket]);
  run('terraform', ['-chdir=' + dir].concat(mode.applyArgs));    // on your machine it shows the plan and asks for confirmation
  const out = outputs(dir);
  migrate(out.function_names.migrate);
  const includes = siteFiles().flatMap(f => ['--include', f]);
  run('aws', ['s3', 'sync', '.', 's3://' + out.site_bucket, '--exclude', '*', ...includes, '--delete']);
  run('aws', ['cloudfront', 'create-invalidation', '--distribution-id', out.distribution_id, '--paths', '/*']);
  console.log('Deployed ' + env + ': ' + out.site_url);
}

if (require.main === module) {
  const [cmd, arg, ...rest] = process.argv.slice(2);
  if (cmd === 'lint') lint();
  else if (cmd === 'deploy') deploy(arg, rest);
  else { console.error('usage: node tools/infra.js lint | deploy staging|prod [--ci]'); process.exit(1); }
}
module.exports = { siteFiles, deployMode };
