output "certificate_arn" {
  description = "A validated certificate for the domain, or empty."
  value       = local.enabled ? aws_acm_certificate_validation.this[0].certificate_arn : ""
}

output "zone_id" {
  value = local.enabled ? data.aws_route53_zone.this[0].zone_id : ""
}
