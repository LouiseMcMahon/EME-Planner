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
