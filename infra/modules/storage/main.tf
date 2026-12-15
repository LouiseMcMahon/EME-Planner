# Buckets and the encryption key.
#   site:   the static app (served only through CloudFront; its policy is written by the edge module)
#   photos: users' panorama photos (versioned; old versions kept 30 days, which replaces the local server's trash folder)
#   cache:  shared, non-personal data such as the compact NOAA ionosphere maps
# In a protected environment (prod) Terraform refuses to destroy the KMS key, and the photos bucket refuses to be deleted while it holds photos.
# A disposable environment (a pull request's preview, protect = false) can be destroyed completely: its key is scheduled for deletion in 7 days.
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
  count                   = var.protect ? 1 : 0
  description             = "${var.name_prefix}: photos, cache and per-user QRZ credentials"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  lifecycle {
    prevent_destroy = true
  }
}

# Same key for a disposable environment: no destroy protection, shortest deletion window.
resource "aws_kms_key" "disposable" {
  count                   = var.protect ? 0 : 1
  description             = "${var.name_prefix}: photos, cache and per-user QRZ credentials (disposable)"
  enable_key_rotation     = true
  deletion_window_in_days = 7
}

locals {
  key = var.protect ? aws_kms_key.data[0] : aws_kms_key.disposable[0]
}

resource "aws_kms_alias" "data" {
  name          = "alias/${var.name_prefix}-data"
  target_key_id = local.key.key_id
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
  kms_key_arn     = local.key.arn
  versioning      = true
  noncurrent_days = 30
  force_destroy   = !var.protect
}

module "cache" {
  source        = "../bucket"
  name          = "${var.name_prefix}-cache-${local.suffix}"
  kms_key_arn   = local.key.arn
  force_destroy = true
}
