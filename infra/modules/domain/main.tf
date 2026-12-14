# The site's own address on a domain that is already registered in Route 53 (the hosted zone exists; this only adds records to it).
# Creates the HTTPS certificate, proves ownership with a DNS record, and hands the certificate and zone to the edge module, which adds the
# alias records that point the name at CloudFront. CloudFront only accepts certificates from us-east-1, hence the aliased provider.
# With domain_name empty it creates nothing and the site stays on its *.cloudfront.net address.
terraform {
  required_providers {
    aws = {
      source                = "hashicorp/aws"
      configuration_aliases = [aws.us_east_1]
    }
  }
}

locals {
  enabled  = var.domain_name != ""
  own_cert = local.enabled && var.certificate_arn == "" # request one unless a ready-made (wildcard) certificate is given
}

data "aws_route53_zone" "this" {
  count        = local.enabled ? 1 : 0
  name         = var.zone_name
  private_zone = false
}

resource "aws_acm_certificate" "this" {
  provider          = aws.us_east_1
  count             = local.own_cert ? 1 : 0
  domain_name       = var.domain_name
  validation_method = "DNS"
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "validation" {
  for_each = local.own_cert ? { for o in aws_acm_certificate.this[0].domain_validation_options : o.domain_name => o } : {}
  zone_id  = data.aws_route53_zone.this[0].zone_id
  name     = each.value.resource_record_name
  type     = each.value.resource_record_type
  records  = [each.value.resource_record_value]
  ttl      = 300
}

resource "aws_acm_certificate_validation" "this" {
  provider                = aws.us_east_1
  count                   = local.own_cert ? 1 : 0
  certificate_arn         = aws_acm_certificate.this[0].arn
  validation_record_fqdns = [for r in aws_route53_record.validation : r.fqdn]
}
