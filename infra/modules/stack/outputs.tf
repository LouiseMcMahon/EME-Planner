output "site_url" {
  value = "https://${module.edge.domain_name}"
}

output "site_bucket" {
  value = module.storage.site_bucket_id
}

output "distribution_id" {
  value = module.edge.distribution_id
}

output "app_origin" {
  value = "https://${module.edge.domain_name}"
}

output "function_names" {
  value = module.api.function_names
}

output "cognito_domain" {
  value = module.auth.domain_url
}

output "user_pool_id" {
  value = module.auth.pool_id
}
