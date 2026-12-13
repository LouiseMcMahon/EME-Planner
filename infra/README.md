# Hosting EME planner on AWS (Terraform)

Every AWS resource is defined here; nothing is created by hand in the console. Everything runs in **eu-west-1 (Ireland)**, except the WAF web ACL, which CloudFront requires in us-east-1.

Status: phase 0 (network, buckets, CloudFront, WAF). The database, sign-in, API and monitoring modules are described in their folders and come in later phases. The local server (`npm start`, port 8788 behind Tailscale) is unaffected.

## Layout

| Folder | What it holds |
|---|---|
| `bootstrap/` | One-off: the S3 bucket for Terraform state (versioned, encrypted, HTTPS only). Locking uses S3 lock files, so no DynamoDB table. |
| `modules/bucket/` | A private bucket: public access blocked, owner-enforced, encrypted, HTTPS only, tidy lifecycle. |
| `modules/network/` | VPC with private subnets only, for Aurora. No internet gateway, no NAT, default security group emptied. |
| `modules/storage/` | Site, photos and cache buckets and a KMS key. Photos bucket and key are protected from `terraform destroy`. |
| `modules/edge/` | CloudFront with Origin Access Control, security headers (same CSP as `server/server.js`, plus HSTS), photo-upload CORS, optional custom domain. |
| `modules/waf/` | WAF web ACL: AWS managed Common and Known-bad-inputs rule groups (free) and a per-IP rate limit. |
| `modules/database`, `auth`, `api`, `monitoring` | Later phases (see each README). |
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

This runs `terraform apply` (it shows the plan and asks before changing anything), uploads only the files the local server is allowed to serve (`test/infra-test.js` checks the list), and refreshes CloudFront. The site address is printed at the end (a `*.cloudfront.net` address until a domain is chosen). `npm run deploy:prod` does the same for production.

Checks without touching AWS: `npm run lint:infra` (`terraform fmt -check`, `terraform validate` with no backend, then tflint and checkov if installed).

## Destroying staging

`terraform destroy -var-file=staging.tfvars` in `infra/envs/staging` removes the site and cache buckets (emptied first, as `allow_destroy = true` there). The photos bucket and KMS key have `prevent_destroy` in every environment, because they hold or protect user data: to remove them from staging, empty the bucket yourself and run `terraform state rm module.storage.module.photos module.storage.aws_kms_key.data` first, then delete them in the console, knowing that the KMS key waits 30 days before it is really deleted.

## Custom domain (later)

Set `domain_name`, `acm_certificate_arn` (an ACM certificate in **us-east-1**) and optionally `route53_zone_id` in the env's `*.tfvars`. Cognito callback URLs will follow from the same value once the auth module exists.
