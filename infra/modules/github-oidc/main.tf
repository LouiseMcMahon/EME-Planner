# Lets GitHub Actions deploy without any stored AWS key: a workflow run proves who it is to AWS with a short-lived OpenID Connect token, and AWS hands
# it a role for the next hour. Two roles, each usable only by one workflow of THIS repository, in the GitHub environment of the same name:
#   prod     .github/workflows/deploy.yml as it is on main (runs after a merge)
#   preview  .github/workflows/preview.yml on a pull request from this repository (never from a fork: forks get no token), including the run after a merge that removes the preview
# The preview role cannot touch anything of prod's: an explicit deny on every prod-named resource and on prod's Terraform state.
# The provider is one per AWS account: set create_provider = false if the account already has one for GitHub.
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

locals {
  url = "token.actions.githubusercontent.com"
  # environment -> the workflow runs (job_workflow_ref) that may assume it
  roles = {
    prod = { workflows = ["${var.github_repo}/.github/workflows/deploy.yml@refs/heads/main"], test = "StringEquals" }
    # A run for a MERGED pull request ("closed", which tears the preview down) has no refs/pull ref any more: GitHub runs it from the base branch.
    preview = { workflows = ["${var.github_repo}/.github/workflows/preview.yml@refs/pull/*", "${var.github_repo}/.github/workflows/preview.yml@refs/heads/main"], test = "StringLike" }
  }
}

resource "aws_iam_openid_connect_provider" "github" {
  count          = var.create_provider ? 1 : 0
  url            = "https://${local.url}"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_openid_connect_provider" "existing" {
  count = var.create_provider ? 0 : 1
  url   = "https://${local.url}"
}

locals {
  provider_arn = var.create_provider ? aws_iam_openid_connect_provider.github[0].arn : data.aws_iam_openid_connect_provider.existing[0].arn
}

data "aws_iam_policy_document" "trust" {
  for_each = local.roles
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [local.provider_arn]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.url}:aud"
      values   = ["sts.amazonaws.com"]
    }
    # Which run may sign in: this repository, this environment, and only through the workflow named above.
    condition {
      test     = "StringEquals"
      variable = "${local.url}:sub"
      values   = ["${var.github_subject_prefix}:environment:${each.key}"]
    }
    condition {
      test     = each.value.test
      variable = "${local.url}:job_workflow_ref"
      values   = each.value.workflows
    }
  }
}

resource "aws_iam_role" "deploy" {
  for_each             = local.roles
  name                 = "eme-deploy-${each.key}"
  assume_role_policy   = data.aws_iam_policy_document.trust[each.key].json
  max_session_duration = 3600
}

# Terraform creates and changes every kind of resource in this project (IAM roles, Lambda, Aurora, Cognito, CloudFront, WAF, ...), so the roles need broad
# rights. The protection is who can assume them (above), not what they can do. Narrow this with a custom policy once real deploys show what is needed.
resource "aws_iam_role_policy_attachment" "deploy" {
  for_each   = local.roles
  role       = aws_iam_role.deploy[each.key].name
  policy_arn = var.deploy_policy_arn
}

# A preview may be built from an unreviewed branch, so it must not be able to reach the real site: no action at all on anything named eme-prod*
# (buckets, roles, functions, secrets, the database cluster, ...) or on prod's state file.
data "aws_iam_policy_document" "preview_guard" {
  statement {
    sid     = "NotProd"
    effect  = "Deny"
    actions = ["*"]
    resources = [
      "arn:aws:s3:::eme-prod-*", "arn:aws:s3:::eme-prod-*/*",
      "arn:aws:s3:::${var.state_bucket_name}/prod/*",
      "arn:aws:iam::*:role/eme-prod-*", "arn:aws:iam::*:role/eme-deploy-prod",
      "arn:aws:lambda:*:*:function:eme-prod-*",
      "arn:aws:secretsmanager:*:*:secret:eme-prod/*",
      "arn:aws:rds:*:*:cluster:eme-prod-*", "arn:aws:rds:*:*:db:eme-prod-*",
      "arn:aws:logs:*:*:log-group:/aws/lambda/eme-prod-*", "arn:aws:logs:*:*:log-group:/aws/lambda/eme-prod-*:*",
    ]
  }
  # Many resources are named by a random id (user pools, KMS keys, CloudFront, API Gateway), not by the eme-prod name, so also deny on the tag every
  # prod resource carries (the provider's default_tags in envs/prod: environment = prod).
  statement {
    sid       = "NotTaggedProd"
    effect    = "Deny"
    actions   = ["*"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "aws:ResourceTag/environment"
      values   = ["prod"]
    }
  }
  statement {
    sid       = "NotTheDeployRoles"
    effect    = "Deny"
    actions   = ["iam:*"]
    resources = ["arn:aws:iam::*:role/eme-deploy-*", "arn:aws:iam::*:oidc-provider/${local.url}"]
  }
}

resource "aws_iam_role_policy" "preview_guard" {
  name   = "not-prod"
  role   = aws_iam_role.deploy["preview"].id
  policy = data.aws_iam_policy_document.preview_guard.json
}
