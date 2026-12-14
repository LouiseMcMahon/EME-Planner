// The GitHub workflows and the deploy script's CI mode: no stored AWS keys, prod only by hand, only main, and the required checks match the CI job names.
// Run: node test/workflow-test.js
const fs = require('fs'), path = require('path');
const { deployMode } = require('../tools/infra.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const deploy = read('.github/workflows/deploy.yml'), ci = read('.github/workflows/ci.yml'), rules = JSON.parse(read('.github/rulesets/main.json'));
const files = fs.readdirSync(path.join(__dirname, '..', '.github', 'workflows')).map(f => read('.github/workflows/' + f));

check('no workflow uses stored AWS keys', !files.some(t => /AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|secrets\.AWS/i.test(t)));
check('deploy signs in with OpenID Connect: id-token permission and a role to assume', /id-token:\s*write/.test(deploy) && /role-to-arn:\s*\$\{\{\s*vars\.AWS_ROLE_ARN\s*\}\}/.test(deploy));
check('contents are read-only, and no workflow can write to the repository', files.every(t => !/contents:\s*write/.test(t)) && /contents:\s*read/.test(deploy));
check('the deploy job runs in the GitHub environment of the same name (that is where prod approval is)', /environment:\s*\$\{\{\s*github\.event\.inputs\.environment \|\| 'staging'\s*\}\}/.test(deploy));
check('only a manual run can pick prod: the automatic trigger falls back to staging', /on:\n {2}workflow_run:/.test(deploy) && (deploy.match(/inputs\.environment \|\| 'staging'/g) || []).length >= 3 && !/'prod'/.test(deploy.replace(/options: \[staging, prod\]/, '')));
check('automatic deploys follow a passing CI run of a push to main', /workflow_run\.conclusion == 'success'/.test(deploy) && /workflow_run\.event == 'push'/.test(deploy) && /branches: \[main\]/.test(deploy));
check('manual deploys only from main', /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/.test(deploy));
check('it deploys the commit CI tested', /ref:\s*\$\{\{\s*github\.event\.workflow_run\.head_sha \|\| github\.sha\s*\}\}/.test(deploy));
check('deploys of one environment never overlap and are never cancelled half way', /cancel-in-progress:\s*false/.test(deploy) && /group:\s*deploy-/.test(deploy));
check('it runs the same script as a person would, in CI mode', /node tools\/infra\.js deploy "\$EME_ENV" --ci/.test(deploy));
check('every action is pinned to a major version', [...files.join('\n').matchAll(/uses:\s*([^\s]+)/g)].every(m => /@v\d+$/.test(m[1])), '');

// the ruleset requires exactly CI's job names
const jobNames = [...ci.matchAll(/^ {4}name: (.+)$/gm)].map(m => m[1]);
const required = rules.rules.find(r => r.type === 'required_status_checks').parameters.required_status_checks.map(c => c.context);
check('every required check is the name of a CI job', required.every(n => jobNames.includes(n)), required.filter(n => !jobNames.includes(n)).join(', '));
check('the infrastructure checks are required', required.includes('Infrastructure checks'));

// Terraform: who may assume the deploy roles
const tf = read('infra/modules/github-oidc/main.tf');
check('a role can be assumed only by this repository, its environment, and the deploy workflow on main', /:sub"/.test(tf) && /repo:\$\{var\.github_repo\}:environment:\$\{each\.key\}/.test(tf) && /job_workflow_ref/.test(tf) && /deploy\.yml@refs\/heads\/main/.test(tf) && !/StringLike/.test(tf));
check('the audience must be AWS', /sts\.amazonaws\.com/.test(tf));

// the script's CI mode
const env = (o) => Object.assign({ EME_TF_STATE_BUCKET: 'b' }, o);
check('CI mode: only on GitHub Actions, applies without a prompt', deployMode('staging', ['--ci'], env({ GITHUB_ACTIONS: 'true' })).applyArgs.join() === 'apply,-var-file=staging.tfvars,-auto-approve,-input=false');
check('CI mode is refused on a person\'s machine', /only for GitHub Actions/.test(deployMode('staging', ['--ci'], env({})).error));
check('on your machine: needs an SSO profile, and asks before applying', /AWS_PROFILE/.test(deployMode('prod', [], env({})).error) && deployMode('prod', [], env({ AWS_PROFILE: 'p' })).applyArgs.join() === 'apply,-var-file=prod.tfvars');
check('an unknown environment or a missing state bucket stops it', !!deployMode('dev', [], env({ AWS_PROFILE: 'p' })).error && /state bucket/.test(deployMode('staging', ['--ci'], { GITHUB_ACTIONS: 'true' }).error));
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All workflow tests passed');
