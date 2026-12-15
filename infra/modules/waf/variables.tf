variable "name_prefix" {
  type = string
}

variable "rate_limit_per_5min" {
  description = "Requests one IP address may make in any 5-minute window before it is blocked for a while."
  type        = number
  default     = 1000
}
