-- The role the running app uses: it can read and write rows, and nothing else (no creating, altering or dropping tables, no other schemas).
-- It has no login until the migrate step gives it one with eme_set_app_password (the password comes from Secrets Manager).
CREATE ROLE eme_app NOLOGIN;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO eme_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO eme_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO eme_app;--> statement-breakpoint
CREATE FUNCTION eme_set_app_password(pw text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER ROLE eme_app WITH LOGIN PASSWORD %L', pw);
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION eme_set_app_password(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION eme_set_app_password(text) TO CURRENT_USER;
