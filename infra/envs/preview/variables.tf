variable "pr_number" {
  description = "The pull request this copy belongs to."
  type        = number
}

variable "zone_name" {
  type    = string
  default = "emeplanner.com"
}

variable "build_dir" {
  description = "Where tools/build-lambda.js wrote the bundles."
  type        = string
  default     = "../../../dist/lambda"
}
