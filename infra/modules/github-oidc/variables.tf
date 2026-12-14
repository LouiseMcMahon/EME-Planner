variable "github_repo" {
  description = "owner/name of the GitHub repository allowed to deploy, for example LouiseMcMahon/EME-Planner."
  type        = string
}

variable "environments" {
  description = "GitHub environments that get a deploy role."
  type        = list(string)
  default     = ["staging", "prod"]
}

variable "create_provider" {
  description = "Create the GitHub OpenID Connect provider. False if this AWS account already has one."
  type        = bool
  default     = true
}

variable "deploy_policy_arn" {
  type    = string
  default = "arn:aws:iam::aws:policy/AdministratorAccess"
}
