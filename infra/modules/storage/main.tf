# Buckets and the encryption key.
#   site:   the static app (served only through CloudFront; its policy is written by the edge module)
#   photos: users' panorama photos (versioned; old versions kept 30 days, which replaces the local server's trash folder)
#   cache:  shared, non-personal data such as the compact NOAA ionosphere maps
# The photos bucket and the KMS key hold or protect user data, so Terraform refuses to destroy them in any environment.
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

data "aws_caller_identity" "current" {}

locals {
  suffix = data.aws_caller_identity.current.account_id
}

resource "aws_kms_key" "data" {
  description             = "${var.name_prefix}: photos, cache and per-user QRZ credentials"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_kms_alias" "data" {
  name          = "alias/${var.name_prefix}-data"
  target_key_id = aws_kms_key.data.key_id
}

# CloudFront reads this bucket through Origin Access Control, so it uses S3-managed encryption (no KMS grant to CloudFront needed).
module "site" {
  source          = "../bucket"
  name            = "${var.name_prefix}-site-${local.suffix}"
  versioning      = true
  noncurrent_days = 30
  force_destroy   = var.allow_destroy
  manage_policy   = false
}

module "photos" {
  source          = "../bucket"
  name            = "${var.name_prefix}-photos-${local.suffix}"
  kms_key_arn     = aws_kms_key.data.arn
  versioning      = true
  noncurrent_days = 30
  force_destroy   = false
}

module "cache" {
  source        = "../bucket"
  name          = "${var.name_prefix}-cache-${local.suffix}"
  kms_key_arn   = aws_kms_key.data.arn
  force_destroy = true
}
