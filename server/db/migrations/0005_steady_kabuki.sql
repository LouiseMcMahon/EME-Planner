-- IF NOT EXISTS / the DO block: an earlier build of this branch created the same table as migration 0004 in pull request previews before main took that number.
CREATE TABLE IF NOT EXISTS "shares" (
	"dataset_id" bigint PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"bands" jsonb NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	CONSTRAINT "shares_code_unique" UNIQUE("code")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "shares" ADD CONSTRAINT "shares_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
