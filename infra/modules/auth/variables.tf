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

variable "ses_identity_arn" {
  description = "A verified SES identity to send the emails from (see modules/ses). Empty: Cognito's own sender, which looks anonymous and is capped at about 50 emails a day."
  type        = string
  default     = ""
}

variable "from_email" {
  description = "The From address, for example: EME Planner <noreply@emeplanner.com>. Only used with an SES identity."
  type        = string
  default     = ""
}
