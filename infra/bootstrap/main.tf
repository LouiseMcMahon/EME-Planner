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

module "state_bucket" {
  source        = "../modules/bucket"
  name          = var.state_bucket_name
  versioning    = true
  force_destroy = false
}

output "state_bucket" {
  value = module.state_bucket.id
}
