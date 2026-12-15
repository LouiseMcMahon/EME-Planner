# Everything runs in eu-west-1 (Ireland). The WAF web ACL for CloudFront has to live in us-east-1, hence the second provider.
provider "aws" {
  region = "eu-west-1"
  default_tags {
    tags = { project = "eme-planner", environment = "preview-${var.pr_number}", managed_by = "terraform" }
  }
}

provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = { project = "eme-planner", environment = "preview-${var.pr_number}", managed_by = "terraform" }
  }
}

# One disposable copy per pull request: eme-pr-<number>, at https://pr-<number>.preview.emeplanner.com, made when the pull request is opened,
# updated on every push and destroyed when it is closed (.github/workflows/preview.yml). Its state is separate (preview/pr-<number>/terraform.tfstate).
data "aws_acm_certificate" "preview" {
  provider    = aws.us_east_1
  domain      = "*.preview.${var.zone_name}"
  statuses    = ["ISSUED"]
  most_recent = true
}

module "stack" {
  source         = "../../modules/stack"
  providers      = { aws = aws, aws.us_east_1 = aws.us_east_1 }
  name           = "eme-pr-${var.pr_number}"
  build_dir      = var.build_dir
  disposable     = true
  shared_network = true
  monitoring     = false
  # the end-to-end tests load many pages from one address (a CI runner): the real site's limit would block them
  rate_limit_per_5min = 20000
  db_max_capacity     = 1
  domain_name         = "pr-${var.pr_number}.preview.${var.zone_name}"
  zone_name           = var.zone_name
  send_from_domain    = true
  certificate_arn     = data.aws_acm_certificate.preview.arn
}
