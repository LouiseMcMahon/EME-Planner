output "site_bucket_id" {
  value = module.site.id
}

output "site_bucket_arn" {
  value = module.site.arn
}

output "site_bucket_domain" {
  value = module.site.regional_domain_name
}

output "photos_bucket_id" {
  value = module.photos.id
}

output "photos_bucket_arn" {
  value = module.photos.arn
}

output "cache_bucket_id" {
  value = module.cache.id
}

output "cache_bucket_arn" {
  value = module.cache.arn
}

output "kms_key_arn" {
  value = aws_kms_key.data.arn
}
