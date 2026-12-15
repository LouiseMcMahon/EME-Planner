output "api_id" {
  value = aws_apigatewayv2_api.this.id
}

output "execution_arn" {
  value = aws_apigatewayv2_api.this.execution_arn
}

output "domain" {
  description = "The gateway's hostname (no https://): CloudFront's API origin."
  value       = replace(aws_apigatewayv2_api.this.api_endpoint, "https://", "")
}

output "origin_secret" {
  description = "Sent by CloudFront in the x-origin-verify header; checked by the Lambdas (server/origin-guard.js)."
  value       = random_password.origin.result
  sensitive   = true
}
