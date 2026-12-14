# Lets GitHub Actions deploy without any stored AWS key: a workflow run proves who it is to AWS with a short-lived OpenID Connect token, and AWS hands
# it a role for the next hour. One role per environment; each can be assumed only by .github/workflows/deploy.yml on the main branch of THIS repository,
# running in the GitHub environment of the same name (so prod's role needs prod's approval rule to have been passed).
# The provider is one per AWS account: set create_provider = false if the account already has one for GitHub.
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

locals {
  url = "token.actions.githubusercontent.com"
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
  for_each = toset(var.environments)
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
    # Which run may sign in: this repository, this environment, and only through the deploy workflow as it exists on main.
    condition {
      test     = "StringEquals"
      variable = "${local.url}:sub"
      values   = ["repo:${var.github_repo}:environment:${each.key}"]
    }
    condition {
      test     = "StringEquals"
      variable = "${local.url}:job_workflow_ref"
      values   = ["${var.github_repo}/.github/workflows/deploy.yml@refs/heads/main"]
    }
  }
}

resource "aws_iam_role" "deploy" {
  for_each             = toset(var.environments)
  name                 = "eme-deploy-${each.key}"
  assume_role_policy   = data.aws_iam_policy_document.trust[each.key].json
  max_session_duration = 3600
}

# Terraform creates and changes every kind of resource in this project (IAM roles, Lambda, Aurora, Cognito, CloudFront, WAF, ...), so the role needs broad
# rights. The protection is who can assume it (above), not what it can do. Narrow this with a custom policy once the first deploys have shown what is needed.
resource "aws_iam_role_policy_attachment" "deploy" {
  for_each   = toset(var.environments)
  role       = aws_iam_role.deploy[each.key].name
  policy_arn = var.deploy_policy_arn
}
