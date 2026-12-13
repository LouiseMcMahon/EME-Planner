output "site_url" {
  value = "https://${module.edge.domain_name}"
}

output "site_bucket" {
  value = module.storage.site_bucket_id
}

output "distribution_id" {
  value = module.edge.distribution_id
}
