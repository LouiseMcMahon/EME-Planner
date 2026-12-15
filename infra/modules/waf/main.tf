# WAF for CloudFront. Must be created in us-east-1: the caller passes the us-east-1 provider.
# Free AWS managed rule groups only (no Bot Control or other paid groups), plus a per-IP rate limit, which replaces the
# local server's in-memory failed-sign-in limiter (that cannot work across Lambda instances).
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

locals {
  managed_groups = {
    AWSManagedRulesCommonRuleSet         = 2
    AWSManagedRulesKnownBadInputsRuleSet = 3
  }
}

resource "aws_wafv2_web_acl" "this" {
  name  = "${var.name_prefix}-edge"
  scope = "CLOUDFRONT"

  default_action {
    allow {}
  }

  rule {
    name     = "rate-per-ip"
    priority = 1
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit              = var.rate_limit_per_5min
        aggregate_key_type = "IP"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.name_prefix}-rate-per-ip"
      sampled_requests_enabled   = true
    }
  }

  dynamic "rule" {
    for_each = local.managed_groups
    content {
      name     = rule.key
      priority = rule.value
      override_action {
        none {}
      }
      statement {
        managed_rule_group_statement {
          vendor_name = "AWS"
          name        = rule.key
          # The common rule set blocks request bodies over 8 KB. Saved settings (up to 1 MB) and photos (up to 4 MB) are larger,
          # and the API checks their size and shape itself, so that one rule only counts.
          dynamic "rule_action_override" {
            for_each = rule.key == "AWSManagedRulesCommonRuleSet" ? ["SizeRestrictions_BODY"] : []
            content {
              name = rule_action_override.value
              action_to_use {
                count {}
              }
            }
          }
        }
      }
      visibility_config {
        cloudwatch_metrics_enabled = true
        metric_name                = "${var.name_prefix}-${rule.key}"
        sampled_requests_enabled   = true
      }
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "${var.name_prefix}-edge"
    sampled_requests_enabled   = true
  }
}
