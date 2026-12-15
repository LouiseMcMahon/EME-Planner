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

module "stack" {
  source              = "../../modules/stack"
  providers           = { aws = aws, aws.us_east_1 = aws.us_east_1 }
  name                = "eme-${var.environment}"
  build_dir           = var.build_dir
  domain_name         = var.domain_name
  zone_name           = var.zone_name
  send_from_domain    = true
  rate_limit_per_5min = var.rate_limit_per_5min
  db_max_capacity     = var.db_max_capacity
  alert_email         = var.alert_email
  monthly_budget_usd  = var.monthly_budget_usd
}
