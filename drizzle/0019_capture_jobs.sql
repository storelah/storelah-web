ALTER TABLE "captures" ADD COLUMN "client_key" text;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "app_id" uuid;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "captures_tenant_client_key" ON "captures" USING btree ("tenant_id","client_key");--> statement-breakpoint
CREATE INDEX "captures_processing" ON "captures" USING btree ("updated_at") WHERE status = 'processing';