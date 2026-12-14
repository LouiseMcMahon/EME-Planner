// The GitHub workflows and the deploy script's CI mode: no stored AWS keys, prod only after a merge to main, previews only for this repository's own pull
// requests, and the required checks match the CI job names.
// Run: node test/workflow-test.js
const fs = require('fs'), path = require('path');
const { planFor } = require('../tools/infra.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const deploy = read('.github/workflows/deploy.yml'), preview = read('.github/workflows/preview.yml'), ci = read('.github/workflows/ci.yml'), rules = JSON.parse(read('.github/rulesets/main.json'));
const files = fs.readdirSync(path.join(__dirname, '..', '.github', 'workflows')).map(f => read('.github/workflows/' + f));

check('no workflow uses stored AWS keys', !files.some(t => /AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|secrets\.AWS/i.test(t)));
check('both deploying workflows sign in with OpenID Connect: id-token permission and a role to assume', [deploy, preview].every(t => /id-token:\s*write/.test(t) && /role-to-assume:\s*\$\{\{\s*vars\.AWS_ROLE_ARN\s*\}\}/.test(t)));
check('no workflow can write to the repository contents', files.every(t => !/contents:\s*write/.test(t)) && /contents:\s*read/.test(deploy) && /contents:\s*read/.test(preview));
check('every action is pinned to a major version', [...files.join('\n').matchAll(/uses:\s*([^\s]+)/g)].every(m => /@v\d+$/.test(m[1])));

// prod
check('prod deploys in the "prod" environment, after a passing CI run of a push to main, or by hand from main', /environment:\s*prod\n/.test(deploy) && /workflow_run\.conclusion == 'success'/.test(deploy) && /workflow_run\.event == 'push'/.test(deploy) && /branches: \[main\]/.test(deploy)
  && /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/.test(deploy));
check('prod deploys the commit CI tested, one at a time, never cancelled half way', /ref:\s*\$\{\{\s*github\.event\.workflow_run\.head_sha \|\| github\.sha\s*\}\}/.test(deploy) && /cancel-in-progress:\s*false/.test(deploy) && /group:\s*deploy-prod/.test(deploy));
check('prod runs the script for prod only', /node tools\/infra\.js deploy prod --ci/.test(deploy) && !/preview/.test(deploy.replace(/#.*$/gm, '')));

// previews
check('previews run on pull requests (not pull_request_target), for opened, reopened, pushed and closed', /on:\n {2}pull_request:\n {4}types: \[opened, reopened, synchronize, closed\]/.test(preview) && !/pull_request_target/.test(preview));
check('a preview is only built and destroyed for pull requests from this repository, never a fork', (preview.match(/head\.repo\.full_name == github\.repository/g) || []).length === 2);
check('previews use the "preview" environment and one run per pull request at a time', (preview.match(/environment: preview/g) || []).length === 2 && /group: preview-\$\{\{ github\.event\.pull_request\.number \}\}/.test(preview) && /cancel-in-progress:\s*false/.test(preview));
check('a preview is built when opened or pushed to, and destroyed when closed', /github\.event\.action != 'closed'/.test(preview) && /github\.event\.action == 'closed'/.test(preview) && /deploy preview --pr "\$PR" --ci/.test(preview) && /destroy preview --pr "\$PR" --ci/.test(preview));
check('the pull request gets one comment with the link, updated rather than repeated', /pull-requests:\s*write/.test(preview) && /<!-- eme-preview -->/.test(preview) && /updateComment/.test(preview) && /createComment/.test(preview) && /SITE_URL/.test(preview));
check('a failed preview, and a failed removal, say so on the pull request', /Preview failed/.test(preview) && /Removing the preview failed/.test(preview));
check('the preview workflow never targets prod', !/deploy prod|destroy prod|environment: prod/.test(preview));

check('previews are tested for real: the same feature tests against the deployed copy, with a masked, per-run test account, removed afterwards', /E2E_LIVE_URL: \$\{\{ steps\.deploy\.outputs\.site_url \}\}/.test(preview) && /::add-mask::\$password/.test(preview) && /admin-create-user/.test(preview) && /admin-delete-user/.test(preview) && /npx playwright test/.test(preview) && /E2E_LIVE_PASSWORD/.test(preview));
check('the link comment only says tests passed after they ran', preview.indexOf('npx playwright test') < preview.indexOf('Preview ready'));

// the ruleset requires exactly CI's job names
const jobNames = [...ci.matchAll(/^ {4}name: (.+)$/gm)].map(m => m[1]);
const required = rules.rules.find(r => r.type === 'required_status_checks').parameters.required_status_checks.map(c => c.context);
check('every required check is the name of a CI job', required.every(n => jobNames.includes(n)), required.filter(n => !jobNames.includes(n)).join(', '));
check('the infrastructure checks are required', required.includes('Infrastructure checks'));

// Terraform: who may assume the deploy roles
const tf = read('infra/modules/github-oidc/main.tf');
check('roles can be assumed only by this repository, in their own environment, from their own workflow', /:sub"/.test(tf) && /\$\{var\.github_subject_prefix\}:environment:\$\{each\.key\}/.test(tf) && /job_workflow_ref/.test(tf)
  && /deploy\.yml@refs\/heads\/main/.test(tf) && /preview\.yml@refs\/pull\/\*/.test(tf) && /sts\.amazonaws\.com/.test(tf));
check('the preview role is explicitly denied prod (by name and by tag) and the deploy roles themselves', /NotTaggedProd/.test(tf) && /aws:ResourceTag\/environment/.test(tf) && /sid\s*=\s*"NotProd"/.test(tf) && /effect\s*=\s*"Deny"/.test(tf) && /eme-deploy-prod/.test(tf) && /NotTheDeployRoles/.test(tf));

// the script
const env = o => Object.assign({ EME_TF_STATE_BUCKET: 'b' }, o), gh = env({ GITHUB_ACTIONS: 'true' });
const prod = planFor('prod', ['--ci'], gh), prev = planFor('preview', ['--pr', '12', '--ci'], gh);
check('prod in CI: its own state, no prompt', prod.applyArgs.join() === 'apply,-var-file=prod.tfvars,-auto-approve,-input=false' && prod.initArgs.includes('-backend-config=key=prod/terraform.tfstate'));
check('a preview in CI: a state file of its own per pull request, and the number as a variable', prev.initArgs.includes('-backend-config=key=preview/pr-12/terraform.tfstate') && prev.applyArgs.join() === 'apply,-var,pr_number=12,-auto-approve,-input=false' && prev.destroyArgs.join() === 'destroy,-var,pr_number=12,-auto-approve,-input=false');
check('different pull requests never share state', planFor('preview', ['--pr', '13', '--ci'], gh).initArgs.join() !== prev.initArgs.join());
check('a pull request number must be a plain positive number, and prod takes none', ['', 'x', '0', '-1', '1; rm', '1.5', '12345678'].every(n => !!planFor('preview', ['--pr', n, '--ci'], gh).error) && !!planFor('preview', ['--ci'], gh).error && !!planFor('prod', ['--pr', '1', '--ci'], gh).error);
check('CI mode is refused on a person\'s machine', /only for GitHub Actions/.test(planFor('prod', ['--ci'], env({})).error));
check('on your machine: needs an SSO profile, and asks before applying', /AWS_PROFILE/.test(planFor('prod', [], env({})).error) && planFor('prod', [], env({ AWS_PROFILE: 'p' })).applyArgs.join() === 'apply,-var-file=prod.tfvars');
check('an unknown environment (staging is gone) or a missing state bucket stops it', !!planFor('staging', [], env({ AWS_PROFILE: 'p' })).error && /state bucket/.test(planFor('prod', ['--ci'], { GITHUB_ACTIONS: 'true' }).error));
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All workflow tests passed');
