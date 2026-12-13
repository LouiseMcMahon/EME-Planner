# State in the bootstrap bucket, locked with an S3 lock file. The bucket name is passed at init time:
#   terraform init -backend-config="bucket=<state bucket>"   (npm run deploy:staging does this from EME_TF_STATE_BUCKET)
terraform {
  backend "s3" {
    key          = "staging/terraform.tfstate"
    region       = "eu-west-1"
    encrypt      = true
    use_lockfile = true
  }
}
