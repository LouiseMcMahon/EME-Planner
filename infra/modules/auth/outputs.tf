output "pool_id" {
  value = aws_cognito_user_pool.this.id
}

output "pool_arn" {
  value = aws_cognito_user_pool.this.arn
}

output "client_id" {
  value = aws_cognito_user_pool_client.this.id
}

output "domain_url" {
  description = "Cognito's managed login address, https://<prefix>.auth.<region>.amazoncognito.com"
  value       = "https://${aws_cognito_user_pool_domain.this.domain}.auth.${data.aws_region.current.region}.amazoncognito.com"
}

output "secret_arn" {
  value = aws_secretsmanager_secret.auth.arn
}

data "aws_region" "current" {}
