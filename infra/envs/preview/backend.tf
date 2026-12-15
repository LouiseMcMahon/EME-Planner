# State in the bootstrap bucket, one file per pull request. Both are given at init time:
#   terraform init -backend-config="bucket=<state bucket>" -backend-config="key=preview/pr-<number>/terraform.tfstate"
# (tools/infra.js does this).
terraform {
  backend "s3" {
    region       = "eu-west-1"
    encrypt      = true
    use_lockfile = true
  }
}
