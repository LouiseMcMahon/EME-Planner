variable "name_prefix" {
  type = string
}

variable "site_bucket_id" {
  type = string
}

variable "site_bucket_arn" {
  type = string
}

variable "site_bucket_domain" {
  description = "The site bucket's regional domain name."
  type        = string
}

variable "photos_bucket_id" {
  type = string
}

variable "web_acl_arn" {
  description = "WAF web ACL (scope CLOUDFRONT, created in us-east-1)."
  type        = string
}

variable "api_domain" {
  description = "API Gateway hostname (no scheme). Empty until the API phase: the /api and /auth behaviours appear once it is set."
  type        = string
  default     = ""
}

variable "price_class" {
  description = "PriceClass_100 serves from Europe and North America edge locations only (cheapest)."
  type        = string
  default     = "PriceClass_100"
}

# Custom domain: all three empty for now (no domain chosen). The certificate must be an ACM certificate in us-east-1.
variable "domain_name" {
  type    = string
  default = ""
}

variable "acm_certificate_arn" {
  type    = string
  default = ""
}

variable "route53_zone_id" {
  type    = string
  default = ""
}

variable "origin_secret" {
  description = "Header value CloudFront adds to every request to the API, so the API can tell it came through CloudFront (and the firewall)."
  type        = string
  sensitive   = true
  default     = ""
}
