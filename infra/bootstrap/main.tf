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

variable "region" {
  type    = string
  default = "eu-west-1"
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
  source          = "../modules/github-oidc"
  github_repo     = var.github_repo
  create_provider = var.create_github_provider
}

output "github_deploy_roles" {
  description = "Set each as the AWS_ROLE_ARN variable of the GitHub environment with the same name."
  value       = module.github.role_arns
}
