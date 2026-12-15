output "distribution_id" {
  value = aws_cloudfront_distribution.this.id
}

output "domain_name" {
  description = "The address users open (the cloudfront.net name until a custom domain is set)."
  value       = local.has_domain ? var.domain_name : aws_cloudfront_distribution.this.domain_name
}
