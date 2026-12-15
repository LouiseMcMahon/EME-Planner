# The HTTP API that CloudFront forwards /api/* and /auth/* to. The Lambda integrations and routes are added by the api module (they need this API's id);
# the gateway is a separate module so CloudFront can learn its address before the functions (which need CloudFront's address) are built.
terraform {
  required_providers {
    aws    = { source = "hashicorp/aws" }
    random = { source = "hashicorp/random" }
  }
}

resource "aws_apigatewayv2_api" "this" {
  name          = "${var.name_prefix}-api"
  protocol_type = "HTTP"
  # No CORS: the page and the API share one address (CloudFront), so browsers never make a cross-origin request.
}

# A secret that only CloudFront knows: it adds it to every request it forwards, and the Lambdas refuse requests without it, so the gateway's own public address
# cannot be used to get around the firewall in front of CloudFront.
resource "random_password" "origin" {
  length  = 40
  special = false
}

resource "aws_cloudwatch_log_group" "access" {
  name              = "/aws/apigateway/${var.name_prefix}-api"
  retention_in_days = var.log_days
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.this.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_burst_limit = var.burst_limit
    throttling_rate_limit  = var.rate_limit
  }

  # No headers, cookies, query strings or bodies in the log: they carry tokens and coordinates.
  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.access.arn
    format          = jsonencode({ requestId = "$context.requestId", time = "$context.requestTime", method = "$context.httpMethod", route = "$context.routeKey", status = "$context.status", latency = "$context.responseLatency", integrationError = "$context.integrationErrorMessage" })
  }
}
