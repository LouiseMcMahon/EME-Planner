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
