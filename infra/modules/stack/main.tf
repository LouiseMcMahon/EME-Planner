# One complete copy of the app on AWS: network, storage, CloudFront and WAF, database, sign-in, API and (optionally) monitoring.
# envs/prod is the real site; envs/preview is one disposable copy per pull request. They differ only in the variables below.
terraform {
  required_providers {
    aws = {
      source                = "hashicorp/aws"
      configuration_aliases = [aws.us_east_1]
    }
  }
}

locals {
  name_prefix = var.name
}

# Own network (prod), or the one shared by every preview: a VPC is limited to 5 per region, and the database security group has no rules, so sharing is harmless.
module "network" {
  count       = var.shared_network ? 0 : 1
  source      = "../network"
  name_prefix = local.name_prefix
}

data "aws_vpc" "shared" {
  count = var.shared_network ? 1 : 0
  tags  = { Name = "eme-preview-shared-vpc" }
}

data "aws_subnets" "shared" {
  count = var.shared_network ? 1 : 0
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.shared[0].id]
  }
}

data "aws_security_group" "shared" {
  count  = var.shared_network ? 1 : 0
  vpc_id = data.aws_vpc.shared[0].id
  tags   = { Name = "eme-preview-shared-db" }
}

locals {
  subnet_ids        = var.shared_network ? data.aws_subnets.shared[0].ids : module.network[0].private_subnet_ids
  security_group_id = var.shared_network ? data.aws_security_group.shared[0].id : module.network[0].db_security_group_id
}

module "storage" {
  source        = "../storage"
  name_prefix   = local.name_prefix
  protect       = !var.disposable
  allow_destroy = var.disposable
}

module "waf" {
  source              = "../waf"
  providers           = { aws = aws.us_east_1 }
  name_prefix         = local.name_prefix
  rate_limit_per_5min = var.rate_limit_per_5min
}

module "domain" {
  source          = "../domain"
  providers       = { aws.us_east_1 = aws.us_east_1 }
  domain_name     = var.domain_name
  zone_name       = var.zone_name
  certificate_arn = var.certificate_arn
}

module "edge" {
  source              = "../edge"
  name_prefix         = local.name_prefix
  site_bucket_id      = module.storage.site_bucket_id
  site_bucket_arn     = module.storage.site_bucket_arn
  site_bucket_domain  = module.storage.site_bucket_domain
  photos_bucket_id    = module.storage.photos_bucket_id
  web_acl_arn         = module.waf.web_acl_arn
  api_domain          = module.apigw.domain
  origin_secret       = module.apigw.origin_secret
  domain_name         = var.domain_name
  acm_certificate_arn = module.domain.certificate_arn
  route53_zone_id     = module.domain.zone_id
}

module "database" {
  source              = "../database"
  name_prefix         = local.name_prefix
  subnet_ids          = local.subnet_ids
  security_group_id   = local.security_group_id
  kms_key_arn         = module.storage.kms_key_arn
  max_capacity        = var.db_max_capacity
  deletion_protection = !var.disposable
}

# The gateway first (CloudFront needs its address), then CloudFront, then sign-in (it needs CloudFront's address), then the functions.
module "apigw" {
  source      = "../apigw"
  name_prefix = local.name_prefix
}

data "aws_sesv2_email_identity" "mail" {
  count          = var.send_from_domain ? 1 : 0
  email_identity = var.zone_name
}

module "auth" {
  source              = "../auth"
  name_prefix         = local.name_prefix
  app_origin          = "https://${module.edge.domain_name}"
  kms_key_arn         = module.storage.kms_key_arn
  deletion_protection = !var.disposable
  ses_identity_arn    = var.send_from_domain ? data.aws_sesv2_email_identity.mail[0].arn : ""
  from_email          = "EME Planner <noreply@${var.zone_name}>"
}

module "api" {
  source              = "../api"
  name_prefix         = local.name_prefix
  build_dir           = var.build_dir
  app_origin          = "https://${module.edge.domain_name}"
  origin_secret       = module.apigw.origin_secret
  api_id              = module.apigw.api_id
  api_execution_arn   = module.apigw.execution_arn
  db_cluster_arn      = module.database.cluster_arn
  db_name             = module.database.database_name
  db_app_secret_arn   = module.database.app_secret_arn
  db_owner_secret_arn = module.database.owner_secret_arn
  kms_key_arn         = module.storage.kms_key_arn
  photos_bucket_id    = module.storage.photos_bucket_id
  photos_bucket_arn   = module.storage.photos_bucket_arn
  cache_bucket_id     = module.storage.cache_bucket_id
  cache_bucket_arn    = module.storage.cache_bucket_arn
  cognito_pool_id     = module.auth.pool_id
  cognito_pool_arn    = module.auth.pool_arn
  cognito_client_id   = module.auth.client_id
  cognito_domain_url  = module.auth.domain_url
  auth_secret_arn     = module.auth.secret_arn
}

module "monitoring" {
  count              = var.monitoring ? 1 : 0
  source             = "../monitoring"
  name_prefix        = local.name_prefix
  function_names     = module.api.function_names
  api_id             = module.apigw.api_id
  distribution_id    = module.edge.distribution_id
  db_cluster_id      = module.database.cluster_id
  db_max_capacity    = var.db_max_capacity
  alert_email        = var.alert_email
  monthly_budget_usd = var.monthly_budget_usd
  allow_destroy      = var.disposable
}
