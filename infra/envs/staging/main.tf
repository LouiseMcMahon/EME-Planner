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

module "edge" {
  source              = "../../modules/edge"
  name_prefix         = local.name_prefix
  site_bucket_id      = module.storage.site_bucket_id
  site_bucket_arn     = module.storage.site_bucket_arn
  site_bucket_domain  = module.storage.site_bucket_domain
  photos_bucket_id    = module.storage.photos_bucket_id
  web_acl_arn         = module.waf.web_acl_arn
  api_domain          = var.api_domain
  domain_name         = var.domain_name
  acm_certificate_arn = var.acm_certificate_arn
  route53_zone_id     = var.route53_zone_id
}
