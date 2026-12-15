-- The app role also needs the counters behind the tables' generated ids (serial columns such as datasets.id); without them every first save failed with
-- "permission denied for sequence". Only USAGE and SELECT: it still cannot reset a counter.
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO eme_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO eme_app;
