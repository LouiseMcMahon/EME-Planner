variable "domain_name" {
  description = "The site's address, for example emeplanner.com or staging.emeplanner.com. Empty: no custom domain."
  type        = string
  default     = ""
}

variable "zone_name" {
  description = "The Route 53 hosted zone that holds it, for example emeplanner.com."
  type        = string
  default     = "emeplanner.com"
}

variable "certificate_arn" {
  description = "An existing, issued certificate in us-east-1 that covers domain_name (for example a wildcard). Empty: request one."
  type        = string
  default     = ""
}
