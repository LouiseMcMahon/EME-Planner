variable "name" {
  description = "Globally unique bucket name."
  type        = string
}

variable "kms_key_arn" {
  description = "KMS key for encryption at rest; null for S3-managed keys (needed where CloudFront reads the bucket)."
  type        = string
  default     = null
}

variable "versioning" {
  type    = bool
  default = false
}

variable "noncurrent_days" {
  description = "Days to keep old versions of objects (only with versioning)."
  type        = number
  default     = null
}

variable "force_destroy" {
  description = "Allow terraform destroy to delete a bucket that still holds objects. Keep false for anything holding user data."
  type        = bool
  default     = false
}

variable "extra_policy_statements" {
  description = "Extra IAM policy documents (JSON) merged into the bucket policy."
  type        = list(string)
  default     = []
}

variable "manage_policy" {
  description = "Write the bucket policy here. False when the caller writes it (see main.tf)."
  type        = bool
  default     = true
}
