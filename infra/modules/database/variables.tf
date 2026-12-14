variable "name_prefix" {
  type = string
}

variable "subnet_ids" {
  type = list(string)
}

variable "security_group_id" {
  type = string
}

variable "kms_key_arn" {
  type = string
}

variable "engine_version" {
  description = "Aurora PostgreSQL version. Auto-pause (minimum capacity 0) needs 13.15, 14.12, 15.7, 16.3 or later."
  type        = string
  default     = "16.11"
}

variable "max_capacity" {
  description = "Most Aurora capacity units (ACUs) it may scale to: this is the cost ceiling."
  type        = number
  default     = 2
}

variable "backup_days" {
  type    = number
  default = 35
}

variable "deletion_protection" {
  description = "Refuse to delete the cluster, and take a final snapshot if it is ever deleted. True in prod."
  type        = bool
  default     = true
}
