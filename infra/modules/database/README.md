# database (to be built in a later phase)

Aurora Serverless v2 PostgreSQL in the private subnets from `network`: `serverlessv2_scaling_configuration` min 0 (auto-pause) / max N, `enable_http_endpoint = true` (RDS Data API), `manage_master_user_password` (Secrets Manager), storage encrypted with the storage module's KMS key, 35-day backup retention, deletion protection and `prevent_destroy`. Also the Secrets Manager secret for the least-privilege `eme_app` database role. Phase 2.
