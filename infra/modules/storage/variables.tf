variable "name_prefix" {
  type = string
}

variable "allow_destroy" {
  description = "Let terraform destroy empty the site bucket (staging only). Photos and the KMS key are always protected."
  type        = bool
  default     = false
}
