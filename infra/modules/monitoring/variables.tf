variable "name_prefix" {
  type = string
}

variable "function_names" {
  description = "Map of short name -> Lambda function name (must include api)."
  type        = map(string)
}

variable "api_id" {
  type = string
}

variable "db_cluster_id" {
  type = string
}

variable "db_max_capacity" {
  type = number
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

variable "allow_destroy" {
  type    = bool
  default = false
}

variable "distribution_id" {
  description = "The CloudFront distribution, for the traffic widget on the usage dashboard."
  type        = string
}
