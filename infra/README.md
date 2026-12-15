# Hosting EME planner on AWS (Terraform)

Every AWS resource is defined here; nothing is created by hand in the console. Everything runs in **eu-west-1 (Ireland)**, except the WAF web ACL, which CloudFront requires in us-east-1.

Status: all modules are written and pass `terraform validate`, but nothing has been applied to a real AWS account, so expect to fix small things on the first `plan`/`apply` (Cognito passkey settings and the Aurora engine version are the likeliest). The local server (`npm start`, port 8788 behind Tailscale) is unaffected.

## Layout

| Folder | What it holds |
|---|---|
| `bootstrap/` | One-off: the S3 bucket for Terraform state (versioned, encrypted, HTTPS only). Locking uses S3 lock files, so no DynamoDB table. |
| `modules/bucket/` | A private bucket: public access blocked, owner-enforced, encrypted, HTTPS only, tidy lifecycle. |
| `modules/network/` | VPC with private subnets only, for Aurora. No internet gateway, no NAT, default security group emptied. |
| `modules/storage/` | Site, photos and cache buckets and a KMS key. Photos bucket and key are protected from `terraform destroy`. |
| `modules/edge/` | CloudFront with Origin Access Control, security headers (same CSP as `server/server.js`, plus HSTS), photo-upload CORS, optional custom domain. |
| `modules/waf/` | WAF web ACL: AWS managed Common and Known-bad-inputs rule groups (free) and a per-IP rate limit. |
| `modules/database/` | Aurora Serverless v2 PostgreSQL (capacity 0 when idle, Data API, 35-day backups, KMS) and the secret for the restricted `eme_app` role. |
| `modules/auth/` | Cognito user pool (Essentials tier: email + password, passkeys, optional authenticator-app MFA), a confidential app client, managed login, and the auth Lambda's secret. |
| `modules/apigw/` | The HTTP API gateway (throttled, access log without headers or bodies). Separate from `api` so CloudFront can learn its address first. |
| `modules/api/` | The five Lambdas (api, auth, iono, migrate, purge), one least-privilege IAM role each, routes, schedules, log groups. |
| `modules/monitoring/` | Alarms to an SNS topic, a monthly budget, CloudTrail, and the `<prefix>-usage` CloudWatch dashboard (visitors, feature counts, traffic). Set `alert_email` in the tfvars to get mail. |
| `modules/stack/` | One complete copy of the app (everything above wired together). |
| `envs/prod`, `envs/preview` | `prod` is the real site. `preview` is one disposable copy per pull request. Each calls `modules/stack` with its own state file. |

Two deliberate choices in the WAF:
- No paid rule groups (no Bot Control), and no Cognito Plus: revisit if abuse shows up.
- AWS's Common rule set blocks request bodies over 8 KB. Saved settings (up to 1 MB) and photos (up to 4 MB) are bigger, and the API checks their size and shape itself, so that one rule (`SizeRestrictions_BODY`) only counts.

## Prerequisites

- Terraform 1.10 or newer (`winget install Hashicorp.Terraform`).
- AWS CLI v2 (`winget install Amazon.AWSCLI`), signed in with an **SSO profile** (`aws configure sso`, then `aws sso login --profile <name>`). Do not create long-lived access keys.
- Optional, for `npm run lint:infra`: `tflint` and `checkov` (skipped with a message when missing).

## First time

```powershell
$env:AWS_PROFILE = "<your sso profile>"
terraform -chdir=infra/bootstrap init
terraform -chdir=infra/bootstrap apply -var "state_bucket_name=<globally unique name>"
```

## Deploy

```powershell
$env:AWS_PROFILE = "<your sso profile>"
$env:EME_TF_STATE_BUCKET = "<the state bucket name>"
npm run deploy:prod
```

This builds the Lambda bundles, runs `terraform apply` (it shows the plan and asks before changing anything), runs the database migrations through the migrate Lambda, uploads only the files the local server is allowed to serve (`test/infra-test.js` checks the list), and refreshes CloudFront. The site address is printed at the end (a `*.cloudfront.net` address until a domain is chosen). `npm run deploy:prod` does the same for production.

Checks without touching AWS: `npm run lint:infra` (`terraform fmt -check`, `terraform validate` with no backend, then tflint and checkov if installed).

## Deploying from GitHub

Two workflows do the deploying, so nobody needs AWS access on their own machine for routine work.

- **Every pull request gets its own copy of the whole app** (`.github/workflows/preview.yml`) at `https://pr-<number>.preview.emeplanner.com`. It is built when the pull request is opened, updated on every push, and **destroyed when the pull request is closed or merged**. The workflow comments the link on the pull request. A preview has its own database, sign-in, buckets and addresses, so test with throwaway accounts; nothing is shared with the real site. Creating one takes roughly 15-25 minutes the first time (CloudFront and the database are slow); later pushes only update it. Only pull requests from branches of this repository get one: a fork has no AWS access.
- **Each preview is tested for real** (`test/e2e/live.spec.js`, run by `preview.yml` after the deploy): the feature tests as a guest, live API and security-header checks, and a real sign-in through Cognito's login page with a throwaway test account that the workflow creates and deletes. The "Preview ready" comment only appears when they pass; if they fail the comment says so and still gives the link. The same tests can be run by hand: `E2E_LIVE_URL=https://pr-<n>.preview.emeplanner.com npx playwright test`.
- **Merging to `main` deploys the real site** (`.github/workflows/deploy.yml`, `https://emeplanner.com`) once CI has passed on `main`. It can also be started by hand from `main` (Actions > Deploy > Run workflow). The `prod` environment has no required reviewer, so a merge goes straight out once CI is green (it is still limited to `main` and to the `eme-deploy-prod` role). To make deploys wait for a click again, add a required reviewer to the `prod` environment in GitHub's settings.
- Both sign in to AWS with OpenID Connect: no AWS keys are stored in GitHub. There are two IAM roles. `eme-deploy-prod` can be assumed only by `deploy.yml` on `main`, in the `prod` environment. `eme-deploy-preview` only by `preview.yml` on a pull request of this repository, in the `preview` environment, and it is explicitly denied everything named `eme-prod*` and prod's Terraform state, so a preview cannot reach the real site (`modules/github-oidc`). Both hold AdministratorAccess apart from that denial, because Terraform creates every kind of resource here. Narrow them once real deploys show what is needed.
- A preview is built from the pull request's own code, so anyone who can push a branch to this repository can run code with the preview role. Keep write access to people you trust; forks cannot do it.
- The CI check **Infrastructure checks** (Terraform format and validate, Lambda build) must pass before merging.
- If a preview is ever left behind (a destroy failed; the pull request comment says so), run `node tools/infra.js destroy preview --pr <number>` with your own SSO profile, or re-run the failed workflow job. Check the AWS console for resources named `eme-pr-<number>`.

Shared by every preview, created once by the bootstrap: one VPC for the databases (an account may have only 5), and one wildcard certificate for `*.preview.emeplanner.com`.

One-time setup (the first run has to be on your machine, because the state bucket and the roles do not exist yet):

```powershell
$env:AWS_PROFILE = "<your sso profile>"
terraform -chdir=infra/bootstrap init
terraform -chdir=infra/bootstrap apply -var "state_bucket_name=<globally unique name>"
# if the account already has a GitHub OIDC provider, add: -var "create_github_provider=false"
terraform -chdir=infra/bootstrap output github_deploy_roles
```

Then on GitHub (replace the values; `gh` is the GitHub CLI):

```powershell
gh variable set EME_TF_STATE_BUCKET --body "<the state bucket name>"
gh api -X PUT repos/LouiseMcMahon/EME-Planner/environments/prod --input prod-environment.json
gh api -X PUT repos/LouiseMcMahon/EME-Planner/environments/preview
gh variable set AWS_ROLE_ARN --env prod --body "<prod role arn from the output>"
gh variable set AWS_ROLE_ARN --env preview --body "<preview role arn from the output>"
```

where `prod-environment.json` is `{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}`, followed by `gh api repos/LouiseMcMahon/EME-Planner/environments/prod/deployment-branch-policies -f name=main` so prod can only be used from `main`. (`preview` is deliberately not restricted to a branch: it is used from pull request refs.) Finally update the branch ruleset, which also requires the "Infrastructure checks" check: `gh api -X PUT repos/LouiseMcMahon/EME-Planner/rulesets/<id> --input .github/rulesets/main.json` (`gh api repos/LouiseMcMahon/EME-Planner/rulesets` lists the id).

`test/workflow-test.js` checks the workflows' safety properties (no stored keys, prod only after a merge to main, previews never for forks and never touching prod, required checks match job names).

## Sign-in settings

Cognito (`modules/auth`): email and password, passkeys, optional authenticator-app code. Passwords need at least 8 characters with a lower-case letter, an upper-case letter and a number (the choice is ours: this is a hobby site, and passkeys are the stronger option). There is no check against leaked-password lists (that is a paid Cognito feature). Sign-in attempts are limited by Cognito itself, and requests by the firewall (1000 per 5 minutes per address on prod).

## Email and the sign-in pages

- **Email from our own domain.** Cognito's sign-up and password-reset emails go out through Amazon SES from `EME Planner <noreply@emeplanner.com>`, with the subject and text written for this app (`modules/auth`). The SES identity for the domain is made once in the bootstrap (`modules/ses`): DKIM (3 DNS records), a `mail.emeplanner.com` return domain (MX and SPF) and a DMARC record, all in the Route 53 zone. It is shared by prod and the previews. A preview sends real emails to whatever address someone signs up with; the end-to-end tests use `@example.com` accounts made by an admin call, so they send nothing. SES must be out of its sandbox (account-level, checked with `aws sesv2 get-account`: it is) or it only sends to verified addresses. Replies to `noreply@` go nowhere (no mailbox is set up).
- **Sign-in pages in the app's look.** Cognito's managed login is branded with the app's dark palette, the logo and the favicon (`modules/auth/branding/`): `settings.json` is Cognito's own default settings with the colours from `style.css` applied (`test/infra-test.js` checks they still match), `logo.svg` and `favicon.ico` are the assets. To change the look, edit those files and deploy. Cognito does not let the pages load the app's own CSS or fonts, so the match is by colour and logo, not identical.

## Destroying things

A preview is destroyed completely by the workflow when its pull request closes (`node tools/infra.js destroy preview --pr <number>`; it refuses prod). Its key is scheduled for deletion in 7 days and its secrets are deleted at once, so the same pull request number can be built again.

Prod is protected: the KMS key has `prevent_destroy`, the photos bucket and database refuse deletion while they hold data, the user pool has deletion protection, and the script cannot destroy it. To remove prod you would have to lift each of those on purpose.

## Custom domain (emeplanner.com)

`emeplanner.com` is registered in Route 53, so its hosted zone already exists and Terraform only adds records to it (`modules/domain`, `modules/edge`):

- **prod** is `https://emeplanner.com` (`domain_name` in `envs/prod/prod.tfvars`); a **preview** is `https://pr-<number>.preview.emeplanner.com`, covered by one wildcard certificate made in the bootstrap. `zone_name` defaults to `emeplanner.com`.
- Terraform requests the HTTPS certificate in us-east-1 (the only region CloudFront accepts), proves ownership with a DNS record in the zone, then points the name at CloudFront with A and AAAA alias records. The first apply waits a few minutes for the certificate to validate.
- Cognito's callback and logout addresses, the cookies and the photo-upload CORS follow the same address automatically. Nothing else needs changing.
- Not done: `www.emeplanner.com` (add it as a second name on the certificate and distribution if you want it to redirect or work), email on the domain, and passkeys tied to the domain (they currently use the Cognito sign-in address; see `modules/auth`).
- Setting `domain_name = ""` goes back to the `*.cloudfront.net` address.

## After the first deploy (checks to do by hand)

Sign up with an email address, confirm it, add a passkey, sign out and back in; create a second account and check it cannot see the first one's data; confirm `document.cookie` shows none of the session cookies; send a cross-site POST and see it refused; check the response headers with `curl -I`; delete an account and check its rows and photos are gone. `data.html` section 9 lists what is still unverified.

## Bringing your existing data across (one-off)

Take a snapshot (`node server/restore.js snapshot`), sign in on the hosted site, copy the value of the `__Host-eme_at` cookie from the browser's developer tools, then run `node tools/import-snapshot.js data/snapshots/<name> https://<your site>` with `EME_COOKIE` set (details at the top of that file). It never reads the live `data/` folder, never overwrites settings the account already has, and does not carry panorama photos (snapshots do not hold them).
