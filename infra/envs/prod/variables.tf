variable "environment" {
  type = string
}

variable "allow_destroy" {
  description = "Let terraform destroy empty the site bucket. True only for staging."
  type        = bool
  default     = false
}

variable "rate_limit_per_5min" {
  type    = number
  default = 1000
}

variable "api_domain" {
  description = "Set in the API phase."
  type        = string
  default     = ""
}

variable "domain_name" {
  description = "Custom domain: none chosen yet."
  type        = string
  default     = ""
}

variable "acm_certificate_arn" {
  type    = string
  default = ""
}

variable "route53_zone_id" {
  type    = string
  default = ""
}
