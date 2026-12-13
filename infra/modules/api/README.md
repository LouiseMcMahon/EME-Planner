# api (to be built in a later phase)

API Gateway HTTP API with routes for `/api/*` and `/auth/*`; Lambdas (API, auth BFF, ionosphere refresh, migrate, purge) packaged with `archive_file`, reserved concurrency, EventBridge schedules, least-privilege IAM roles, CloudWatch log groups with retention, stage throttling. Its hostname is passed to `edge` as `api_domain`. Phases 2-3.
