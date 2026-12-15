variable "name_prefix" {
  type = string
}

variable "protect" {
  description = "Protect user data: the KMS key cannot be destroyed and the photos bucket cannot be force-deleted. False only for a pull request preview."
  type        = bool
  default     = true
}

variable "allow_destroy" {
  description = "Let terraform destroy empty the site bucket."
  type        = bool
  default     = false
}
