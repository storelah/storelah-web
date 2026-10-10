CREATE TABLE "waitlist" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"source" text,
	"user_agent" text,
	"ip_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waitlist_email_unique" UNIQUE("email")
);
--> statement-breakpoint
-- Global, owner-only: the default privileges from 0001/0013 would hand it to app_user and payload_cms.
REVOKE ALL ON "waitlist" FROM "app_user";--> statement-breakpoint
REVOKE ALL ON "waitlist" FROM payload_cms;--> statement-breakpoint
REVOKE ALL ON SEQUENCE "waitlist_id_seq" FROM "app_user", payload_cms;
