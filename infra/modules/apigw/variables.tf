variable "name_prefix" {
  type = string
}

variable "log_days" {
  type    = number
  default = 30
}

variable "burst_limit" {
  type    = number
  default = 50
}

variable "rate_limit" {
  type    = number
  default = 25
}
