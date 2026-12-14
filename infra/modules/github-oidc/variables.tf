variable "github_repo" {
  description = "owner/name of the GitHub repository allowed to deploy, for example LouiseMcMahon/EME-Planner."
  type        = string
}

variable "state_bucket_name" {
  description = "The Terraform state bucket: the preview role is denied prod's part of it."
  type        = string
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

variable "github_subject_prefix" {
  description = "How GitHub starts this repository's token subject. New repositories use immutable ids: repo:Owner@<owner id>/Name@<repo id>. Read it with: gh api repos/<owner>/<name>/actions/oidc/customization/sub"
  type        = string
}
