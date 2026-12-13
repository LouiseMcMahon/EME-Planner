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
