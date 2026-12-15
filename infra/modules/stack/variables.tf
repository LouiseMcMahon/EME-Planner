variable "name" {
  description = "Prefix of every resource name, for example eme-prod or eme-pr-12."
  type        = string
}

variable "disposable" {
  description = "A copy that can be destroyed completely (a pull request preview): nothing is protected from deletion, user data buckets can be emptied by destroy, no final database snapshot."
  type        = bool
  default     = false
}

variable "shared_network" {
  description = "Use the VPC shared by all previews (created in infra/bootstrap) instead of creating one."
  type        = bool
  default     = false
}

variable "monitoring" {
  description = "Alarms, budget and audit trail. Off for previews."
  type        = bool
  default     = true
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

variable "build_dir" {
  description = "Where tools/build-lambda.js wrote the bundles."
  type        = string
}

variable "alert_email" {
  type    = string
  default = ""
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
  type    = string
  default = "emeplanner.com"
}

variable "certificate_arn" {
  description = "An existing issued certificate in us-east-1 that covers domain_name (the previews' wildcard). Empty: request one."
  type        = string
  default     = ""
}

variable "send_from_domain" {
  description = "Send the sign-in emails from the domain's own verified SES identity (made in the bootstrap) instead of Cognito's anonymous sender."
  type        = bool
  default     = false
}
