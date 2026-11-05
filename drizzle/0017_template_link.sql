ALTER TABLE "apps" ADD COLUMN "template_slug" text;--> statement-breakpoint
ALTER TABLE "apps" ADD COLUMN "template_revision" integer;--> statement-breakpoint
ALTER TABLE "apps" ADD COLUMN "client_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "apps_tenant_client_key" ON "apps" USING btree ("tenant_id","client_key") WHERE "apps"."client_key" is not null;