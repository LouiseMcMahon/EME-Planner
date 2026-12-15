// Infrastructure checks and deploys (Terraform in infra/). See infra/README.md.
//   node tools/infra.js lint              terraform fmt + validate (no AWS access needed), then tflint and checkov when installed
//   node tools/infra.js deploy prod|preview --pr <n>    build the Lambda bundles, terraform apply, run the database migrations, upload the static app,
//   node tools/infra.js destroy preview --pr <n>        invalidate CloudFront. Needs AWS_PROFILE and EME_TF_STATE_BUCKET; on GitHub the workflows run these with --ci
//                                                       (signed in by OIDC, no stored keys): deploy.yml for prod after a merge, preview.yml for a pull request.
// Only the files the local server is allowed to serve are uploaded (server/site-files.js: top-level *.html and *.css, and js/*.js).
'use strict';
const { spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), INFRA = path.join(ROOT, 'infra');
const ROOTS = ['bootstrap', 'envs/preview', 'envs/prod'];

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

// How a run signs in, which Terraform folder and state it uses, and how it applies. On your machine: an SSO profile and a confirmation prompt. On GitHub
// Actions (--ci): the workflow has already signed in with OIDC, and it is the workflow's own rules (merged to main; a pull request from this repository)
// that decide to run. Returns { error } when something is missing.
//   prod     envs/prod, state prod/terraform.tfstate
//   preview  envs/preview, one copy per pull request (--pr <number>), state preview/pr-<number>/terraform.tfstate
const USAGE = 'usage: node tools/infra.js deploy prod | deploy preview --pr <number> | destroy preview --pr <number> [--ci]';
// What is wrong with the arguments, or null.
function argError(env, args, pr) {
  if (!['prod', 'preview'].includes(env)) return USAGE;
  if (env === 'preview' && !/^[1-9][0-9]{0,6}$/.test(pr)) return 'A preview needs the pull request number: --pr <number>';
  return env === 'prod' && args.includes('--pr') ? 'prod is not per pull request: leave out --pr' : null;
}
// What is wrong with how this run is signed in, or null.
function signInError(ci, environ) {
  if (ci && environ.GITHUB_ACTIONS !== 'true') return '--ci is only for GitHub Actions. Run without it on your own machine.';
  if (!ci && !environ.AWS_PROFILE) return 'Set AWS_PROFILE to an AWS SSO profile first (aws sso login --profile <name>). Long-lived keys are not used.';
  return environ.EME_TF_STATE_BUCKET ? null : 'Set EME_TF_STATE_BUCKET to the state bucket created by infra/bootstrap.';
}
function planFor(env, args, environ) {
  const ci = args.includes('--ci'), i = args.indexOf('--pr'), pr = (i >= 0 && args[i + 1]) || '';
  const error = argError(env, args, pr) || signInError(ci, environ);
  if (error) return { error };
  const key = env === 'prod' ? 'prod/terraform.tfstate' : 'preview/pr-' + pr + '/terraform.tfstate';
  const vars = env === 'prod' ? ['-var-file=prod.tfvars'] : ['-var', 'pr_number=' + pr], auto = ci ? ['-auto-approve', '-input=false'] : [];
  return { ci, env, pr, dir: env, initArgs: ['init', '-input=false', '-backend-config=bucket=' + environ.EME_TF_STATE_BUCKET, '-backend-config=key=' + key],
    applyArgs: ['apply'].concat(vars, auto), destroyArgs: ['destroy'].concat(vars, auto) };
}

function start(env, args) {
  const plan = planFor(env, args, process.env);
  if (plan.error) { console.error(plan.error); process.exit(1); }
  return Object.assign(plan, { dirPath: path.join(INFRA, 'envs', plan.dir) });
}

// Hand a value to the next step of a GitHub workflow.
function setOutput(name, value) { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, name + '=' + value + '\n'); }

function deploy(env, args) {
  const plan = start(env, args), tf = (a) => run('terraform', ['-chdir=' + plan.dirPath].concat(a));
  run('node', ['tools/build-lambda.js']);
  tf(plan.initArgs);
  tf(plan.applyArgs);    // on your machine it shows the plan and asks for confirmation
  const out = outputs(plan.dirPath);
  migrate(out.function_names.migrate);
  const files = siteFiles(), big = f => /\.(wasm|onnx)$/.test(f), includes = files.filter(f => !big(f)).flatMap(f => ['--include', f]);
  run('aws', ['s3', 'sync', '.', 's3://' + out.site_bucket, '--exclude', '*', ...includes, '--delete']);
  // The camera AI's runtime and network are large and change rarely: tell browsers and the CDN to keep them for a week, with the right type.
  for (const [ext, type] of [['wasm', 'application/wasm'], ['onnx', 'application/octet-stream']]) {
    const own = files.filter(f => f.endsWith('.' + ext)).flatMap(f => ['--include', f]);
    if (own.length) run('aws', ['s3', 'sync', '.', 's3://' + out.site_bucket, '--exclude', '*', ...own, '--content-type', type, '--cache-control', 'public, max-age=604800']);
  }
  run('aws', ['cloudfront', 'create-invalidation', '--distribution-id', out.distribution_id, '--paths', '/*']);
  setOutput('site_url', out.site_url);
  setOutput('user_pool_id', out.user_pool_id);
  console.log('Deployed ' + env + (plan.pr ? ' for pull request ' + plan.pr : '') + ': ' + out.site_url);
}

// Removes a pull request's preview completely. Never prod.
function destroy(env, args) {
  if (env !== 'preview') { console.error('Only a preview can be destroyed with this script.'); process.exit(1); }
  const plan = start(env, args), tf = (a) => run('terraform', ['-chdir=' + plan.dirPath].concat(a));
  run('node', ['tools/build-lambda.js']);       // Terraform reads the function bundles even to destroy them
  tf(plan.initArgs);
  tf(plan.destroyArgs);
  console.log('Destroyed the preview of pull request ' + plan.pr);
}

if (require.main === module) {
  const [cmd, arg, ...rest] = process.argv.slice(2);
  if (cmd === 'lint') lint();
  else if (cmd === 'deploy') deploy(arg, rest);
  else if (cmd === 'destroy') destroy(arg, rest);
  else { console.error('usage: node tools/infra.js lint | deploy prod | deploy preview --pr <n> | destroy preview --pr <n> [--ci]'); process.exit(1); }
}
module.exports = { siteFiles, planFor };
