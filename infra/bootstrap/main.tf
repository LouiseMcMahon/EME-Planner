# One-off: the S3 bucket that holds Terraform state for every environment. Run once per AWS account (see infra/README.md).
# State locking uses S3 native lock files (use_lockfile in each env's backend), so no DynamoDB lock table is needed.
terraform {
  required_version = ">= 1.10.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { project = "eme-planner", managed_by = "terraform", component = "tf-state" }
  }
}

provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = { project = "eme-planner", managed_by = "terraform", component = "tf-state" }
  }
}

variable "region" {
  type    = string
  default = "eu-west-1"
}

variable "zone_name" {
  description = "The Route 53 hosted zone that holds the domain."
  type        = string
  default     = "emeplanner.com"
}

variable "state_bucket_name" {
  description = "Globally unique name for the Terraform state bucket."
  type        = string
}

variable "github_repo" {
  description = "owner/name of the GitHub repository that may deploy."
  type        = string
  default     = "LouiseMcMahon/EME-Planner"
}

variable "create_github_provider" {
  description = "False if this AWS account already has a GitHub OpenID Connect provider."
  type        = bool
  default     = true
}

module "state_bucket" {
  source        = "../modules/bucket"
  name          = var.state_bucket_name
  versioning    = true
  force_destroy = false
}

output "state_bucket" {
  value = module.state_bucket.id
}

# Sign-in for GitHub Actions (no stored AWS keys): see modules/github-oidc.
module "github" {
  source                = "../modules/github-oidc"
  github_repo           = var.github_repo
  github_subject_prefix = var.github_subject_prefix
  create_provider       = var.create_github_provider
  state_bucket_name     = var.state_bucket_name
}

# Email from our own domain (Cognito's sign-up and password-reset emails), shared by prod and every preview.
module "ses" {
  source    = "../modules/ses"
  zone_name = var.zone_name
}

# Shared by every pull request preview, so each preview does not need its own VPC (an account may have only 5 per region).
module "preview_network" {
  source      = "../modules/network"
  name_prefix = "eme-preview-shared"
}

# One wildcard certificate for every preview address (pr-<number>.preview.emeplanner.com), so a preview does not wait for its own.
module "preview_certificate" {
  source      = "../modules/domain"
  providers   = { aws.us_east_1 = aws.us_east_1 }
  domain_name = "*.preview.${var.zone_name}"
  zone_name   = var.zone_name
}

output "github_deploy_roles" {
  description = "Set each as the AWS_ROLE_ARN variable of the GitHub environment with the same name."
  value       = module.github.role_arns
}

variable "github_subject_prefix" {
  description = "The start of GitHub's OIDC token subject for this repository (gh api repos/<owner>/<name>/actions/oidc/customization/sub, sub_claim_prefix)."
  type        = string
  default     = "repo:LouiseMcMahon@21160245/EME-Planner@1496244096"
}

output "ses_identity_arn" {
  value = module.ses.identity_arn
}
