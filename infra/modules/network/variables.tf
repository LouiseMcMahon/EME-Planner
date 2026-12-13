variable "name_prefix" {
  type = string
}

variable "cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "az_count" {
  description = "Aurora needs subnets in at least two availability zones."
  type        = number
  default     = 3
}

variable "flow_log_bucket_arn" {
  description = "Optional S3 bucket for VPC flow logs (rejected traffic)."
  type        = string
  default     = null
}
