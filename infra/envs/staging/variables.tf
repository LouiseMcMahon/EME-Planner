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

variable "db_max_capacity" {
  description = "Most Aurora capacity units the database may scale to (the cost ceiling)."
  type        = number
  default     = 2
}

variable "deletion_protection" {
  description = "Protect the database and user pool from deletion. False only for staging."
  type        = bool
  default     = true
}

variable "build_dir" {
  description = "Where tools/build-lambda.js wrote the bundles."
  type        = string
  default     = "../../../dist/lambda"
}

variable "alert_email" {
  description = "Where alarms and budget warnings are mailed; empty means nowhere."
  type        = string
  default     = ""
}

variable "monthly_budget_usd" {
  type    = number
  default = 25
}

variable "domain_name" {
  description = "The site's address on the registered domain; empty keeps the *.cloudfront.net address."
  type        = string
  default     = ""
}

variable "zone_name" {
  description = "The Route 53 hosted zone that already holds the domain."
  type        = string
  default     = "emeplanner.com"
}
