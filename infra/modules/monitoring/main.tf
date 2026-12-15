# Alarms, a budget and an audit trail. Alerts go to one SNS topic; with alert_email empty nothing is mailed (the alarms still show in the console).
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

resource "aws_sns_topic" "alerts" {
  name              = "${var.name_prefix}-alerts"
  kms_master_key_id = "alias/aws/sns"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.alert_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# Any error in any function.
resource "aws_cloudwatch_metric_alarm" "lambda_errors" {
  for_each            = var.function_names
  alarm_name          = "${var.name_prefix}-${each.key}-errors"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = each.value }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 3
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

# Lambda refused to start a copy (concurrency limit): users would see errors.
resource "aws_cloudwatch_metric_alarm" "lambda_throttles" {
  alarm_name          = "${var.name_prefix}-api-throttles"
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  dimensions          = { FunctionName = var.function_names["api"] }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "gateway_5xx" {
  alarm_name          = "${var.name_prefix}-gateway-5xx"
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  dimensions          = { ApiId = var.api_id }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

# Unusually many requests refused by the gateway's rate limit is the sign of abuse (or a bug retrying in a loop).
resource "aws_cloudwatch_metric_alarm" "gateway_4xx" {
  alarm_name          = "${var.name_prefix}-gateway-4xx"
  namespace           = "AWS/ApiGateway"
  metric_name         = "4xx"
  dimensions          = { ApiId = var.api_id }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 2
  threshold           = 500
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

# The database running near its capacity ceiling for 15 minutes.
resource "aws_cloudwatch_metric_alarm" "db_capacity" {
  alarm_name          = "${var.name_prefix}-db-capacity"
  namespace           = "AWS/RDS"
  metric_name         = "ServerlessDatabaseCapacity"
  dimensions          = { DBClusterIdentifier = var.db_cluster_id }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 3
  threshold           = var.db_max_capacity * 0.8
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_budgets_budget" "monthly" {
  name         = "${var.name_prefix}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  dynamic "notification" {
    for_each = var.alert_email == "" ? [] : [{ type = "ACTUAL", pct = 80 }, { type = "FORECASTED", pct = 100 }]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value.pct
      threshold_type             = "PERCENTAGE"
      notification_type          = notification.value.type
      subscriber_email_addresses = [var.alert_email]
    }
  }
}

# ---- audit trail: who did what in this AWS account (management events) ----
module "trail_bucket" {
  source                  = "../bucket"
  name                    = "${var.name_prefix}-trail-${data.aws_caller_identity.current.account_id}"
  kms_key_arn             = null
  versioning              = true
  noncurrent_days         = 365
  force_destroy           = var.allow_destroy
  extra_policy_statements = [data.aws_iam_policy_document.trail.json]
}

data "aws_iam_policy_document" "trail" {
  statement {
    sid       = "AclCheck"
    actions   = ["s3:GetBucketAcl"]
    resources = ["arn:aws:s3:::${var.name_prefix}-trail-${data.aws_caller_identity.current.account_id}"]
    principals {
      type        = "Service"
      identifiers = ["cloudtrail.amazonaws.com"]
    }
  }
  statement {
    sid       = "Write"
    actions   = ["s3:PutObject"]
    resources = ["arn:aws:s3:::${var.name_prefix}-trail-${data.aws_caller_identity.current.account_id}/AWSLogs/${data.aws_caller_identity.current.account_id}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudtrail.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "s3:x-amz-acl"
      values   = ["bucket-owner-full-control"]
    }
  }
}

resource "aws_cloudtrail" "this" {
  name                          = "${var.name_prefix}-trail"
  s3_bucket_name                = module.trail_bucket.id
  include_global_service_events = true
  is_multi_region_trail         = false
  enable_log_file_validation    = true
  depends_on                    = [module.trail_bucket]
}

# ---- usage dashboard: who uses the site and which features ----
# Visitors and feature counts come from the anonymous counter in the API (server/events.js, namespace EmePlanner/Usage); traffic, errors and load come from
# the metrics AWS already keeps. CloudFront metrics live in us-east-1, so those widgets name that region. One dashboard is within the free allowance.
locals {
  region    = data.aws_region.current.region
  usage_ns  = "EmePlanner/Usage"
  events    = ["page_view", "scan_saved", "site_saved", "faraday_on", "qrz_lookup"]
  day       = 86400
  text_note = "Visitors are counted once per day per browser and address (a daily keyed hash that is deleted after two days). Nothing links one day to the next, so weekly and monthly numbers are sums of daily visitors and count a returning person each day. Visits from the sandbox, localhost, automated browsers and browsers sending Do Not Track are not counted."
}

resource "aws_cloudwatch_dashboard" "usage" {
  dashboard_name = "${var.name_prefix}-usage"
  dashboard_body = jsonencode({
    widgets = [
      { type = "text", x = 0, y = 0, width = 24, height = 2, properties = { markdown = "## Usage\n${local.text_note}" } },
      { type = "metric", x = 0, y = 2, width = 6, height = 6, properties = { title = "Visitors per day", region = local.region, view = "bar", stat = "Sum", period = local.day,
      metrics = [[local.usage_ns, "Visitors"]] } },
      { type = "metric", x = 6, y = 2, width = 6, height = 6, properties = { title = "Accounts (counted once a day from the database)", region = local.region, view = "timeSeries", stat = "Maximum", period = local.day,
      metrics = [[local.usage_ns, "Users"]] } },
      { type = "metric", x = 12, y = 2, width = 12, height = 6, properties = { title = "Events per day", region = local.region, view = "timeSeries", stacked = true, stat = "Sum", period = local.day,
      metrics = [for e in local.events : [local.usage_ns, "Events", "Event", e]] } },
      { type = "metric", x = 0, y = 8, width = 12, height = 6, properties = { title = "Page requests at the edge (CloudFront)", region = "us-east-1", view = "timeSeries", stat = "Sum", period = 3600,
      metrics = [["AWS/CloudFront", "Requests", "DistributionId", var.distribution_id, "Region", "Global"]] } },
      { type = "metric", x = 12, y = 8, width = 12, height = 6, properties = { title = "API requests and errors", region = local.region, view = "timeSeries", stat = "Sum", period = 3600,
      metrics = [["AWS/ApiGateway", "Count", "ApiId", var.api_id], [".", "4xx", ".", "."], [".", "5xx", ".", "."]] } },
      { type = "metric", x = 0, y = 14, width = 12, height = 6, properties = { title = "API function: invocations and errors", region = local.region, view = "timeSeries", stat = "Sum", period = 3600,
      metrics = [["AWS/Lambda", "Invocations", "FunctionName", var.function_names["api"]], [".", "Errors", ".", "."]] } },
      { type = "metric", x = 12, y = 14, width = 12, height = 6, properties = { title = "Database capacity (ACU)", region = local.region, view = "timeSeries", stat = "Maximum", period = 3600,
      metrics = [["AWS/RDS", "ServerlessDatabaseCapacity", "DBClusterIdentifier", var.db_cluster_id]] } },
    ]
  })
}
