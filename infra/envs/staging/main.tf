# Everything runs in eu-west-1 (Ireland). The WAF web ACL for CloudFront has to live in us-east-1, hence the second provider.
provider "aws" {
  region = "eu-west-1"
  default_tags {
    tags = { project = "eme-planner", environment = var.environment, managed_by = "terraform" }
  }
}

provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = { project = "eme-planner", environment = var.environment, managed_by = "terraform" }
  }
}

locals {
  name_prefix = "eme-${var.environment}"
}

module "network" {
  source      = "../../modules/network"
  name_prefix = local.name_prefix
}

module "storage" {
  source        = "../../modules/storage"
  name_prefix   = local.name_prefix
  allow_destroy = var.allow_destroy
}

module "waf" {
  source              = "../../modules/waf"
  providers           = { aws = aws.us_east_1 }
  name_prefix         = local.name_prefix
  rate_limit_per_5min = var.rate_limit_per_5min
}

module "domain" {
  source      = "../../modules/domain"
  providers   = { aws.us_east_1 = aws.us_east_1 }
  domain_name = var.domain_name
  zone_name   = var.zone_name
}

module "edge" {
  source              = "../../modules/edge"
  name_prefix         = local.name_prefix
  site_bucket_id      = module.storage.site_bucket_id
  site_bucket_arn     = module.storage.site_bucket_arn
  site_bucket_domain  = module.storage.site_bucket_domain
  photos_bucket_id    = module.storage.photos_bucket_id
  web_acl_arn         = module.waf.web_acl_arn
  api_domain          = module.apigw.domain
  domain_name         = var.domain_name
  acm_certificate_arn = module.domain.certificate_arn
  route53_zone_id     = module.domain.zone_id
}

module "database" {
  source              = "../../modules/database"
  name_prefix         = local.name_prefix
  subnet_ids          = module.network.private_subnet_ids
  security_group_id   = module.network.db_security_group_id
  kms_key_arn         = module.storage.kms_key_arn
  max_capacity        = var.db_max_capacity
  deletion_protection = var.deletion_protection
}

# The gateway first (CloudFront needs its address), then CloudFront, then sign-in (it needs CloudFront's address), then the functions.
module "apigw" {
  source      = "../../modules/apigw"
  name_prefix = local.name_prefix
}

module "auth" {
  source              = "../../modules/auth"
  name_prefix         = local.name_prefix
  app_origin          = "https://${module.edge.domain_name}"
  kms_key_arn         = module.storage.kms_key_arn
  deletion_protection = var.deletion_protection
}

module "api" {
  source              = "../../modules/api"
  name_prefix         = local.name_prefix
  build_dir           = var.build_dir
  app_origin          = "https://${module.edge.domain_name}"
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
  source             = "../../modules/monitoring"
  name_prefix        = local.name_prefix
  function_names     = module.api.function_names
  api_id             = module.apigw.api_id
  db_cluster_id      = module.database.cluster_id
  db_max_capacity    = var.db_max_capacity
  alert_email        = var.alert_email
  monthly_budget_usd = var.monthly_budget_usd
  allow_destroy      = var.allow_destroy
}
