variable "name_prefix" {
  type = string
}

variable "build_dir" {
  description = "Folder with one built bundle per function (dist/lambda)."
  type        = string
}

variable "app_origin" {
  description = "https://... address of the app, no trailing slash."
  type        = string
}

variable "api_id" {
  type = string
}

variable "api_execution_arn" {
  type = string
}

variable "db_cluster_arn" {
  type = string
}

variable "db_name" {
  type = string
}

variable "db_app_secret_arn" {
  type = string
}

variable "db_owner_secret_arn" {
  type = string
}

variable "kms_key_arn" {
  type = string
}

variable "photos_bucket_id" {
  type = string
}

variable "photos_bucket_arn" {
  type = string
}

variable "cache_bucket_id" {
  type = string
}

variable "cache_bucket_arn" {
  type = string
}

variable "cognito_pool_id" {
  type = string
}

variable "cognito_pool_arn" {
  type = string
}

variable "cognito_client_id" {
  type = string
}

variable "cognito_domain_url" {
  type = string
}

variable "auth_secret_arn" {
  type = string
}

variable "log_days" {
  type    = number
  default = 30
}

variable "reserved_concurrency" {
  description = "Reserved concurrency for the api function; -1 means unreserved."
  type        = number
  default     = -1
}

variable "origin_secret" {
  description = "The value of the x-origin-verify header the Lambdas require (from the apigw module)."
  type        = string
  sensitive   = true
}
