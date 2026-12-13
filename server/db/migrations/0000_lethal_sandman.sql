CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "datasets" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"sandbox" boolean DEFAULT false NOT NULL,
	CONSTRAINT "datasets_user_sandbox" UNIQUE("user_id","sandbox")
);
--> statement-breakpoint
CREATE TABLE "state" (
	"dataset_id" bigint PRIMARY KEY NOT NULL,
	"rev" integer NOT NULL,
	"updated_at" text NOT NULL,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "state_backup" (
	"dataset_id" bigint NOT NULL,
	"rev" integer NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"data" jsonb NOT NULL,
	CONSTRAINT "state_backup_dataset_id_rev_pk" PRIMARY KEY("dataset_id","rev")
);
--> statement-breakpoint
CREATE TABLE "scans" (
	"dataset_id" bigint NOT NULL,
	"id" text NOT NULL,
	"created_at" text NOT NULL,
	"label" text NOT NULL,
	"source" text NOT NULL,
	"bin" integer NOT NULL,
	"el" jsonb NOT NULL,
	"ty" jsonb,
	"dp" jsonb,
	"tq" jsonb,
	"photo" jsonb,
	"lat" double precision,
	"lon" double precision,
	"meta" jsonb,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "scans_dataset_id_id_pk" PRIMARY KEY("dataset_id","id")
);
--> statement-breakpoint
CREATE TABLE "photos" (
	"dataset_id" bigint NOT NULL,
	"id" text NOT NULL,
	"s3_key" text NOT NULL,
	"bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "photos_dataset_id_id_pk" PRIMARY KEY("dataset_id","id")
);
--> statement-breakpoint
CREATE TABLE "qrz_creds" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "datasets" ADD CONSTRAINT "datasets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "state" ADD CONSTRAINT "state_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "state_backup" ADD CONSTRAINT "state_backup_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qrz_creds" ADD CONSTRAINT "qrz_creds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;