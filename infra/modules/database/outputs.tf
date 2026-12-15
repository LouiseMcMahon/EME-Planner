output "cluster_arn" {
  value = aws_rds_cluster.this.arn
}

output "database_name" {
  value = local.database
}

output "owner_secret_arn" {
  description = "The master user's secret (managed by AWS). Only the migrate Lambda may read it."
  value       = aws_rds_cluster.this.master_user_secret[0].secret_arn
}

output "app_secret_arn" {
  description = "The restricted eme_app role's login: what the API and purge Lambdas use."
  value       = aws_secretsmanager_secret.app.arn
}

output "cluster_id" {
  value = aws_rds_cluster.this.cluster_identifier
}
