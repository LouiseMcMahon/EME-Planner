// The deploy uploads exactly the files the local server is allowed to serve: never server code, data, tests or settings.
const fs = require('fs'), path = require('path');
const { siteFiles } = require('../tools/infra.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };

const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'server.js'), 'utf8');
const { ALLOWED } = require('../server/site-files.js');
check('the local server uses the shared site-file rule', /require\('\.\/site-files\.js'\)/.test(src) && !/const ALLOWED =/.test(src));
const files = siteFiles();
const bad = files.filter(f => !ALLOWED.test('/' + f));
check('every uploaded file is one the server allows', bad.length === 0, bad.join(', '));
const missing = files.filter(f => !fs.existsSync(path.join(__dirname, '..', f)));
check('every uploaded file exists', missing.length === 0, missing.join(', '));
for (const page of ['index.html', 'scan.html', 'sites.html', 'bands.html', 'qsomap.html', 'obstructions.html', 'data.html', 'style.css', 'js/app.js', 'js/sync.js']) check('uploads ' + page, files.includes(page));
check('nothing outside the app is uploaded', !files.some(f => /^((server|data|test|tools|infra|node_modules)\/|\.)/.test(f)));
// every page the local server serves is uploaded, and every page that uses the sync module loads the sign-in logic first
const served = fs.readdirSync(path.join(__dirname, '..')).filter(f => /\.(html|css)$/.test(f));
check('every top-level page and style is uploaded without being listed anywhere', served.every(f => files.includes(f)), served.filter(f => !files.includes(f)).join(', '));
for (const f of fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.html'))) {
  const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), i = h.indexOf('js/sync.js');
  if (i >= 0) check(f + ' loads authflow.js before sync.js', h.indexOf('js/authflow.js') >= 0 && h.indexOf('js/authflow.js') < i);
}
// Terraform's CloudFront headers must match what the local server sends.
const tfEdge = fs.readFileSync(path.join(__dirname, '..', 'infra', 'modules', 'edge', 'main.tf'), 'utf8');
const csp = /'Content-Security-Policy': "([^"]+)"/.exec(src)[1];
const tfCsp = /\bcsp\s*=\s*"([^"]+)"/.exec(tfEdge);
check('CloudFront CSP is the same as the local server\'s', !!tfCsp && tfCsp[1] === csp);

// ---- the Lambda settings Terraform provides are exactly the ones the entry files read ----
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');   // Windows checkouts use CRLF
const tfApi = read('infra/modules/api/main.tf'), fnBlocks = {};
for (const name of ['api', 'auth', 'iono', 'migrate', 'purge']) {
  const start = tfApi.indexOf('    ' + name + ' = {'), end = tfApi.indexOf('\n    }\n', start);
  fnBlocks[name] = tfApi.slice(start, end);
}
const tfVars = name => new Set([...fnBlocks[name].matchAll(/\b([A-Z][A-Z0-9_]{3,})\s*=/g)].map(m => m[1]).concat(/local\.db_env/.test(fnBlocks[name]) ? ['APP_ORIGIN', 'DB_NAME', 'ORIGIN_SECRET', 'DB_CLUSTER_ARN', 'DB_SECRET_ARN'] : [], /local\.common_env/.test(fnBlocks[name]) ? ['APP_ORIGIN', 'DB_NAME', 'ORIGIN_SECRET'] : []));
const usesVars = name => new Set([...read('server/lambda-' + name + '.js').matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)].map(m => m[1]).filter(v => v !== 'AWS_REGION'));
for (const name of Object.keys(fnBlocks)) {
  const have = tfVars(name), need = usesVars(name), missing = [...need].filter(v => !have.has(v));
  check('lambda ' + name + ': Terraform sets every setting the code reads', missing.length === 0, missing.join(', '));
}
check('every Lambda has its own entry file and is built', require('../tools/build-lambda.js').ENTRIES.every(n => fs.existsSync(path.join(__dirname, '..', 'server', 'lambda-' + n + '.js'))));
// ---- least privilege and no secrets in code ----
const allTf = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory() && f.name !== '.terraform') walk(p); else if (f.name.endsWith('.tf')) allTf.push(p); } })(path.join(__dirname, '..', 'infra'));
const wildcard = allTf.filter(f => /modules[\\/](api|auth|monitoring|database)[\\/]/.test(f) && /actions\s*=\s*\[[^\]]*"[a-z0-9-]*:\*"/.test(fs.readFileSync(f, 'utf8')) && !/bootstrap/.test(f));
check('no IAM policy grants a whole service (service:*)', wildcard.length === 0, wildcard.join(', '));
check('every Lambda policy names its resources (no "*" resources)', !/resources\s*=\s*\["\*"\]/.test(tfApi));
check('prod is emeplanner.com and a preview is pr-<number>.preview.emeplanner.com', /domain_name\s*=\s*"emeplanner\.com"/.test(read('infra/envs/prod/prod.tfvars')) && /domain_name\s*=\s*"pr-\$\{var\.pr_number\}\.preview\.\$\{var\.zone_name\}"/.test(read('infra/envs/preview/main.tf')));
check('the edge gets its certificate and zone from the domain module, and Cognito follows the edge address', /acm_certificate_arn\s*=\s*module\.domain\.certificate_arn/.test(read('infra/modules/stack/main.tf')) && /route53_zone_id\s*=\s*module\.domain\.zone_id/.test(read('infra/modules/stack/main.tf')) && /app_origin\s*=\s*"https:\/\/\$\{module\.edge\.domain_name\}"/.test(read('infra/modules/stack/main.tf')));
check('the certificate is requested in us-east-1 (CloudFront only accepts those)', /provider\s*=\s*aws\.us_east_1/.test(read('infra/modules/domain/main.tf')) && /us_east_1\s*=\s*aws\.us_east_1/.test(read('infra/envs/prod/main.tf')) && /us_east_1\s*=\s*aws\.us_east_1/.test(read('infra/envs/preview/main.tf')));
check('prod and previews are the same stack with different settings (neither repeats the wiring)', ['prod', 'preview'].every(e => /source\s*=\s*"\.\.\/\.\.\/modules\/stack"/.test(read('infra/envs/' + e + '/main.tf')) && !/module "(database|auth|api|edge)"/.test(read('infra/envs/' + e + '/main.tf'))));
check('only a preview is disposable: prod protects its data', /disposable\s*=\s*true/.test(read('infra/envs/preview/main.tf')) && !/disposable/.test(read('infra/envs/prod/main.tf')) && /variable "disposable"[^}]*default\s*=\s*false/s.test(read('infra/modules/stack/variables.tf')) && /deletion_protection\s*=\s*!var\.disposable/.test(read('infra/modules/stack/main.tf')));
check('the API cannot be reached except through CloudFront: CloudFront adds a secret header and the API and sign-in Lambdas refuse requests without it', /custom_header\s*\{[^}]*x-origin-verify/s.test(read('infra/modules/edge/main.tf')) && /ORIGIN_SECRET\s*=\s*var\.origin_secret/.test(read('infra/modules/api/main.tf')) && /origin_secret\s*=\s*module\.apigw\.origin_secret/.test(read('infra/modules/stack/main.tf')) && /sensitive\s*=\s*true/.test(read('infra/modules/apigw/outputs.tf')) && ['lambda-api', 'lambda-auth'].every(f => /guardOrigin\(.*ORIGIN_SECRET/.test(read('server/' + f + '.js'))));
// sign-in emails come from our domain, and the sign-in pages look like the app
const brand = JSON.parse(read('infra/modules/auth/branding/settings.json')), css = read('style.css'), hex = c => '#' + c.slice(0, 6);
check('the sign-in pages use the app\'s own colours (page, panel, line, text, accent from style.css), dark', brand.categories.global.colorSchemeMode === 'DARK'
  && [brand.components.pageBackground.darkMode.color, brand.components.form.darkMode.backgroundColor, brand.components.form.darkMode.borderColor, brand.components.pageText.darkMode.bodyColor, brand.components.primaryButton.darkMode.defaults.backgroundColor].every(c => css.includes(hex(c))));
check('the sign-in pages show the app logo and favicon', brand.components.pageHeader.logo.enabled === true && /category\s*=\s*"PAGE_HEADER_LOGO"/.test(read('infra/modules/auth/main.tf')) && /category\s*=\s*"FAVICON_ICO"/.test(read('infra/modules/auth/main.tf')) && /EME Planner/.test(read('infra/modules/auth/branding/logo.svg')));
check('Cognito sends from our own SES identity (DEVELOPER) when one is given, with a From name that says EME Planner', /email_sending_account\s*=\s*var\.ses_identity_arn == "" \? "COGNITO_DEFAULT" : "DEVELOPER"/.test(read('infra/modules/auth/main.tf')) && /EME Planner <noreply@/.test(read('infra/modules/stack/main.tf')) && /send_from_domain\s*=\s*true/.test(read('infra/envs/prod/main.tf')) && /send_from_domain\s*=\s*true/.test(read('infra/envs/preview/main.tf')));
check('the domain is set up for mail: DKIM (3 records), a MAIL FROM domain with MX and SPF, and DMARC', ['dkim', 'mail_from_mx', 'mail_from_spf', 'dmarc'].every(r => new RegExp('resource "aws_route53_record" "' + r + '"').test(read('infra/modules/ses/main.tf'))) && /count\s*=\s*3/.test(read('infra/modules/ses/main.tf')) && /mail_from_domain/.test(read('infra/modules/ses/main.tf')) && /module "ses"/.test(read('infra/bootstrap/main.tf')));
check('previews share one VPC found by the names the bootstrap gives it, and have no monitoring of their own', /eme-preview-shared-vpc/.test(read('infra/modules/stack/main.tf')) && /name_prefix\s*=\s*"eme-preview-shared"/.test(read('infra/bootstrap/main.tf')) && /monitoring\s*=\s*false/.test(read('infra/envs/preview/main.tf')));
check('previews cannot be reached from prod resources and prod state: the preview role is denied everything named eme-prod', /eme-prod-\*/.test(read('infra/modules/github-oidc/main.tf')) && /prod\/\*/.test(read('infra/modules/github-oidc/main.tf')));
check('the database role used by the running app is not the owner', /DB_SECRET_ARN\s*=\s*var\.db_app_secret_arn/.test(tfApi) && !/DB_OWNER_SECRET_ARN/.test(fnBlocks.api) && /DB_OWNER_SECRET_ARN/.test(fnBlocks.migrate));
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All infra tests passed');
