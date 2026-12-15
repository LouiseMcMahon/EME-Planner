CREATE TABLE "visitor_days" (
	"day" text NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "visitor_days_day_hash_pk" PRIMARY KEY("day","hash")
);
