variable "name_prefix" {
  type = string
}

variable "app_origin" {
  description = "The address of the app, https://... with no trailing slash: where Cognito sends people back to."
  type        = string
}

variable "kms_key_arn" {
  type = string
}

variable "deletion_protection" {
  type    = bool
  default = true
}
