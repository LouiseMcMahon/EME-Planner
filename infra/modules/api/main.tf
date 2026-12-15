# The five Lambda functions, the routes that reach two of them, their schedules, and one least-privilege IAM role each.
#   api      /api/*   the planner's data. Database as the restricted eme_app role; photos and cache buckets; KMS for QRZ logins; Cognito to delete an account.
#   auth     /auth/*  sign-in. Reads only its own secret. Never touches the database.
#   iono     every 3 hours: refreshes the NOAA ionosphere maps in the cache bucket.
#   migrate  run by the deploy script: applies migrations as the database owner and sets the eme_app password.
#   purge    daily: removes scans and photos deleted more than 30 days ago.
# Code comes from dist/lambda/<name>/ (node tools/build-lambda.js).
terraform {
  required_providers {
    aws     = { source = "hashicorp/aws" }
    archive = { source = "hashicorp/archive" }
  }
}

data "aws_region" "current" {}

locals {
  rds_data = ["rds-data:ExecuteStatement", "rds-data:BatchExecuteStatement", "rds-data:BeginTransaction", "rds-data:CommitTransaction", "rds-data:RollbackTransaction"]
  common_env = {
    APP_ORIGIN = var.app_origin
    DB_NAME    = var.db_name
    # the API and sign-in refuse requests that did not come through CloudFront (server/origin-guard.js)
    ORIGIN_SECRET = var.origin_secret
  }
  db_env = merge(local.common_env, { DB_CLUSTER_ARN = var.db_cluster_arn, DB_SECRET_ARN = var.db_app_secret_arn })

  functions = {
    api = {
      timeout = 29
      memory  = 512
      env = merge(local.db_env, {
        PHOTOS_BUCKET     = var.photos_bucket_id
        CACHE_BUCKET      = var.cache_bucket_id
        KMS_KEY_ARN       = var.kms_key_arn
        COGNITO_POOL_ID   = var.cognito_pool_id
        COGNITO_CLIENT_ID = var.cognito_client_id
      })
      statements = [
        { actions = local.rds_data, resources = [var.db_cluster_arn] },
        { actions = ["secretsmanager:GetSecretValue"], resources = [var.db_app_secret_arn] },
        { actions = ["kms:Decrypt", "kms:Encrypt", "kms:GenerateDataKey"], resources = [var.kms_key_arn] },
        { actions = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], resources = ["${var.photos_bucket_arn}/*"] },
        { actions = ["s3:GetObject", "s3:PutObject"], resources = ["${var.cache_bucket_arn}/*"] },
        { actions = ["s3:ListBucket"], resources = [var.cache_bucket_arn] },
        # Without ListBucket, S3 answers a missing object with "access denied" instead of "not found".
        { actions = ["s3:ListBucket"], resources = [var.photos_bucket_arn, var.cache_bucket_arn] },
        { actions = ["cognito-idp:ListUsers", "cognito-idp:AdminDeleteUser"], resources = [var.cognito_pool_arn] },
      ]
    }
    auth = {
      timeout = 15
      memory  = 256
      env = merge(local.common_env, {
        COGNITO_POOL_ID   = var.cognito_pool_id
        COGNITO_CLIENT_ID = var.cognito_client_id
        COGNITO_DOMAIN    = var.cognito_domain_url
        AUTH_SECRET_ARN   = var.auth_secret_arn
      })
      statements = [
        { actions = ["secretsmanager:GetSecretValue"], resources = [var.auth_secret_arn] },
        { actions = ["kms:Decrypt"], resources = [var.kms_key_arn] },
      ]
    }
    iono = {
      timeout = 120
      memory  = 256
      env     = { CACHE_BUCKET = var.cache_bucket_id }
      statements = [
        { actions = ["s3:GetObject", "s3:PutObject"], resources = ["${var.cache_bucket_arn}/*"] },
        { actions = ["s3:ListBucket"], resources = [var.cache_bucket_arn] },
        { actions = ["kms:Decrypt", "kms:GenerateDataKey"], resources = [var.kms_key_arn] },
      ]
    }
    migrate = {
      timeout = 300
      memory  = 512
      env     = merge(local.db_env, { DB_OWNER_SECRET_ARN = var.db_owner_secret_arn })
      statements = [
        { actions = local.rds_data, resources = [var.db_cluster_arn] },
        { actions = ["secretsmanager:GetSecretValue"], resources = [var.db_owner_secret_arn, var.db_app_secret_arn] },
        { actions = ["kms:Decrypt"], resources = [var.kms_key_arn] },
      ]
    }
    purge = {
      timeout = 300
      memory  = 512
      env     = merge(local.db_env, { PHOTOS_BUCKET = var.photos_bucket_id })
      statements = [
        { actions = local.rds_data, resources = [var.db_cluster_arn] },
        { actions = ["secretsmanager:GetSecretValue"], resources = [var.db_app_secret_arn] },
        { actions = ["kms:Decrypt"], resources = [var.kms_key_arn] },
        { actions = ["s3:DeleteObject"], resources = ["${var.photos_bucket_arn}/*"] },
      ]
    }
  }
}

data "archive_file" "code" {
  for_each    = local.functions
  type        = "zip"
  source_dir  = "${var.build_dir}/${each.key}"
  output_path = "${var.build_dir}/${each.key}.zip"
}

resource "aws_cloudwatch_log_group" "fn" {
  for_each          = local.functions
  name              = "/aws/lambda/${var.name_prefix}-${each.key}"
  retention_in_days = var.log_days
}

data "aws_iam_policy_document" "assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "fn" {
  for_each           = local.functions
  name               = "${var.name_prefix}-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.assume.json
}

data "aws_iam_policy_document" "fn" {
  for_each = local.functions
  statement {
    sid       = "Logs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.fn[each.key].arn}:*"]
  }
  dynamic "statement" {
    for_each = each.value.statements
    content {
      actions   = statement.value.actions
      resources = statement.value.resources
    }
  }
}

resource "aws_iam_role_policy" "fn" {
  for_each = local.functions
  name     = "access"
  role     = aws_iam_role.fn[each.key].id
  policy   = data.aws_iam_policy_document.fn[each.key].json
}

resource "aws_lambda_function" "fn" {
  for_each         = local.functions
  function_name    = "${var.name_prefix}-${each.key}"
  role             = aws_iam_role.fn[each.key].arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = data.archive_file.code[each.key].output_path
  source_code_hash = data.archive_file.code[each.key].output_base64sha256
  timeout          = each.value.timeout
  memory_size      = each.value.memory
  # A ceiling on how many copies of the busiest function can run at once (and so on cost). Unset (-1) until the account's concurrency quota allows it.
  reserved_concurrent_executions = each.key == "api" ? var.reserved_concurrency : -1

  environment {
    variables = each.value.env
  }

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.fn[each.key].name
  }

  depends_on = [aws_iam_role_policy.fn]
}

# ---- API Gateway: /api/* -> api, /auth/* -> auth ----
locals {
  routes = { api = "/api/{proxy+}", auth = "/auth/{proxy+}" }
}

resource "aws_apigatewayv2_integration" "fn" {
  for_each               = local.routes
  api_id                 = var.api_id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.fn[each.key].invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "fn" {
  for_each  = local.routes
  api_id    = var.api_id
  route_key = "ANY ${each.value}"
  target    = "integrations/${aws_apigatewayv2_integration.fn[each.key].id}"
}

resource "aws_lambda_permission" "apigw" {
  for_each      = local.routes
  statement_id  = "AllowApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn[each.key].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${var.api_execution_arn}/*/*"
}

# ---- schedules ----
locals {
  schedules = { iono = "rate(3 hours)", purge = "rate(1 day)" }
}

resource "aws_cloudwatch_event_rule" "schedule" {
  for_each            = local.schedules
  name                = "${var.name_prefix}-${each.key}"
  schedule_expression = each.value
}

resource "aws_cloudwatch_event_target" "schedule" {
  for_each = local.schedules
  rule     = aws_cloudwatch_event_rule.schedule[each.key].name
  arn      = aws_lambda_function.fn[each.key].arn
}

resource "aws_lambda_permission" "schedule" {
  for_each      = local.schedules
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn[each.key].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.schedule[each.key].arn
}
