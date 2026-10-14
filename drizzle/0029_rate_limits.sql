CREATE TABLE "rate_limits" (
	"bucket" text NOT NULL,
	"subject" text NOT NULL,
	"window_seconds" integer NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "rate_limits_bucket_subject_window_seconds_window_start_pk" PRIMARY KEY("bucket","subject","window_seconds","window_start")
);
--> statement-breakpoint
CREATE INDEX "rate_limits_expires" ON "rate_limits" USING btree ("expires_at");--> statement-breakpoint
-- Global, owner-only (src/lib/rate-limit.ts writes it through the owner connection): the default privileges from
-- 0001/0013 would hand it to app_user and payload_cms.
REVOKE ALL ON "rate_limits" FROM "app_user";--> statement-breakpoint
REVOKE ALL ON "rate_limits" FROM payload_cms;