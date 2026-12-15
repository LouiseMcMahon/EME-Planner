# Aurora Serverless v2 PostgreSQL in the private subnets, reached by the Lambdas through the RDS Data API (HTTPS + IAM, no connections to manage).
# Capacity can fall to 0 when idle (auto-pause); the first request afterwards waits while it resumes (server/db/retry.js retries for ~30 s).
# Two logins exist: the OWNER (master user, password managed by AWS in Secrets Manager) runs migrations and nothing else; the restricted `eme_app` role
# (created by migration 0001) is what the running app uses. Its password is generated here, kept in its own secret, and set on the role by the migrate Lambda.
terraform {
  required_providers {
    aws    = { source = "hashicorp/aws" }
    random = { source = "hashicorp/random" }
  }
}

locals {
  database = "eme"
}

resource "aws_db_subnet_group" "this" {
  name       = "${var.name_prefix}-db"
  subnet_ids = var.subnet_ids
}

resource "aws_rds_cluster" "this" {
  cluster_identifier = "${var.name_prefix}-db"
  engine             = "aurora-postgresql"
  engine_mode        = "provisioned"
  engine_version     = var.engine_version
  database_name      = local.database
  master_username    = "eme_owner"

  manage_master_user_password   = true
  master_user_secret_kms_key_id = var.kms_key_arn

  enable_http_endpoint   = true
  storage_encrypted      = true
  kms_key_id             = var.kms_key_arn
  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [var.security_group_id]

  backup_retention_period             = var.backup_days
  preferred_backup_window             = "02:00-03:00"
  copy_tags_to_snapshot               = true
  deletion_protection                 = var.deletion_protection
  skip_final_snapshot                 = !var.deletion_protection
  final_snapshot_identifier           = var.deletion_protection ? "${var.name_prefix}-db-final" : null
  iam_database_authentication_enabled = false

  serverlessv2_scaling_configuration {
    min_capacity             = 0
    max_capacity             = var.max_capacity
    seconds_until_auto_pause = 600
  }

  lifecycle {
    prevent_destroy = false
  }
}

resource "aws_rds_cluster_instance" "this" {
  identifier         = "${var.name_prefix}-db-1"
  cluster_identifier = aws_rds_cluster.this.id
  instance_class     = "db.serverless"
  engine             = aws_rds_cluster.this.engine
  engine_version     = aws_rds_cluster.this.engine_version
}

# The restricted role's login. The password is random, lives only in this secret (and Terraform state), and is applied to the role by the migrate Lambda.
resource "random_password" "app" {
  length  = 40
  special = false
}

resource "aws_secretsmanager_secret" "app" {
  name                    = "${var.name_prefix}/db/eme_app"
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.deletion_protection ? 30 : 0 # a disposable environment can be created again under the same name at once
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id     = aws_secretsmanager_secret.app.id
  secret_string = jsonencode({ username = "eme_app", password = random_password.app.result })
}
