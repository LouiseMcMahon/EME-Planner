# Private network for the Aurora cluster only. No internet gateway, no NAT: nothing in it can reach or be reached from the internet.
# The Lambdas do not run in this VPC: they reach the database through the RDS Data API over HTTPS with IAM auth.
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  azs = slice(data.aws_availability_zones.available.names, 0, var.az_count)
}

resource "aws_vpc" "this" {
  cidr_block           = var.cidr
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = "${var.name_prefix}-vpc" }
}

resource "aws_subnet" "private" {
  count             = var.az_count
  vpc_id            = aws_vpc.this.id
  availability_zone = local.azs[count.index]
  cidr_block        = cidrsubnet(var.cidr, 4, count.index)
  tags              = { Name = "${var.name_prefix}-private-${local.azs[count.index]}" }
}

# Lock down the default security group so nothing can use it by accident.
resource "aws_default_security_group" "default" {
  vpc_id = aws_vpc.this.id
}

# For the Aurora cluster: no ingress rules (the Data API does not need any), no egress.
resource "aws_security_group" "db" {
  name        = "${var.name_prefix}-db"
  description = "Aurora cluster: no inbound or outbound network access; reached only through the RDS Data API"
  vpc_id      = aws_vpc.this.id
  tags        = { Name = "${var.name_prefix}-db" }
}

resource "aws_flow_log" "this" {
  count                = var.flow_log_bucket_arn == null ? 0 : 1
  vpc_id               = aws_vpc.this.id
  traffic_type         = "REJECT"
  log_destination_type = "s3"
  log_destination      = var.flow_log_bucket_arn
}
