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
| `modules/monitoring/` | Alarms to an SNS topic, a monthly budget, and CloudTrail. Set `alert_email` in the tfvars to get mail. |
| `envs/staging`, `envs/prod` | Each calls the modules with its own state file and `*.tfvars`. |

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
npm run deploy:staging
```

This builds the Lambda bundles, runs `terraform apply` (it shows the plan and asks before changing anything), runs the database migrations through the migrate Lambda, uploads only the files the local server is allowed to serve (`test/infra-test.js` checks the list), and refreshes CloudFront. The site address is printed at the end (a `*.cloudfront.net` address until a domain is chosen). `npm run deploy:prod` does the same for production.

Checks without touching AWS: `npm run lint:infra` (`terraform fmt -check`, `terraform validate` with no backend, then tflint and checkov if installed).

## Deploying from GitHub

`.github/workflows/deploy.yml` runs the same deploy on GitHub, so nobody needs AWS access on their own machine for routine releases.

- **staging** deploys by itself after CI passes on `main`.
- **prod** deploys only when someone runs the workflow by hand (Actions > Deploy > Run workflow > `prod`), and only after the `prod` environment's required reviewer approves it.
- It signs in to AWS with OpenID Connect: no AWS keys are stored in GitHub. Each environment has an IAM role (`eme-deploy-staging`, `eme-deploy-prod`) that only this repository's `deploy.yml` on `main`, running in the environment of the same name, can assume (`modules/github-oidc`). The roles hold AdministratorAccess because Terraform creates every kind of resource here; the protection is who can assume them. Narrow them once real deploys show what is needed.
- The CI check **Infrastructure checks** (Terraform format and validate, Lambda build) must pass before merging.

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
gh api -X PUT repos/LouiseMcMahon/EME-Planner/environments/staging
gh api -X PUT repos/LouiseMcMahon/EME-Planner/environments/prod --input prod-environment.json
gh variable set AWS_ROLE_ARN --env staging --body "<staging role arn from the output>"
gh variable set AWS_ROLE_ARN --env prod --body "<prod role arn from the output>"
```

where `prod-environment.json` is `{"reviewers":[{"type":"User","id":<your GitHub user id>}],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}` (your id: `gh api user --jq .id`), followed by `gh api repos/LouiseMcMahon/EME-Planner/environments/prod/deployment-branch-policies -f name=main` (and the same for `staging`, with `custom_branch_policies` set the same way) so neither environment can be used from another branch. Finally update the branch ruleset, which now also requires the new check: `gh api -X PUT repos/LouiseMcMahon/EME-Planner/rulesets/<id> --input .github/rulesets/main.json` (`gh api repos/LouiseMcMahon/EME-Planner/rulesets` lists the id).

`test/workflow-test.js` checks the workflow's safety properties (no stored keys, prod only by hand, main only, required checks match job names).

## Destroying staging

`terraform destroy -var-file=staging.tfvars` in `infra/envs/staging` removes the site and cache buckets (emptied first, as `allow_destroy = true` there). The photos bucket and KMS key have `prevent_destroy` in every environment, because they hold or protect user data: to remove them from staging, empty the bucket yourself and run `terraform state rm module.storage.module.photos module.storage.aws_kms_key.data` first, then delete them in the console, knowing that the KMS key waits 30 days before it is really deleted.

## Custom domain (emeplanner.com)

`emeplanner.com` is registered in Route 53, so its hosted zone already exists and Terraform only adds records to it (`modules/domain`, `modules/edge`):

- **prod** is `https://emeplanner.com`, **staging** is `https://staging.emeplanner.com` (`domain_name` in each `*.tfvars`; `zone_name` defaults to `emeplanner.com`).
- Terraform requests the HTTPS certificate in us-east-1 (the only region CloudFront accepts), proves ownership with a DNS record in the zone, then points the name at CloudFront with A and AAAA alias records. The first apply waits a few minutes for the certificate to validate.
- Cognito's callback and logout addresses, the cookies and the photo-upload CORS follow the same address automatically. Nothing else needs changing.
- Not done: `www.emeplanner.com` (add it as a second name on the certificate and distribution if you want it to redirect or work), email on the domain, and passkeys tied to the domain (they currently use the Cognito sign-in address; see `modules/auth`).
- Setting `domain_name = ""` goes back to the `*.cloudfront.net` address.

## After the first deploy (checks to do by hand)

Sign up with an email address, confirm it, add a passkey, sign out and back in; create a second account and check it cannot see the first one's data; confirm `document.cookie` shows none of the session cookies; send a cross-site POST and see it refused; check the response headers with `curl -I`; delete an account and check its rows and photos are gone. `data.html` section 9 lists what is still unverified.

## Bringing your existing data across (one-off)

Take a snapshot (`node server/restore.js snapshot`), sign in on the hosted site, copy the value of the `__Host-eme_at` cookie from the browser's developer tools, then run `node tools/import-snapshot.js data/snapshots/<name> https://<your site>` with `EME_COOKIE` set (details at the top of that file). It never reads the live `data/` folder, never overwrites settings the account already has, and does not carry panorama photos (snapshots do not hold them).
