output "role_arns" {
  description = "environment -> role ARN: store each as the AWS_ROLE_ARN variable of the GitHub environment of that name."
  value       = { for k, r in aws_iam_role.deploy : k => r.arn }
}
