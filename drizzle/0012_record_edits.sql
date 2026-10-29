CREATE TABLE "record_edits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"collection_id" uuid NOT NULL,
	"record_id" uuid NOT NULL,
	"source" text NOT NULL,
	"record_created_at" timestamp with time zone NOT NULL,
	"changes" jsonb NOT NULL,
	"tick" boolean NOT NULL,
	"edited_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "record_edits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "record_edits" ADD CONSTRAINT "record_edits_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_edits" ADD CONSTRAINT "record_edits_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "record_edits_edited" ON "record_edits" USING btree ("edited_at");--> statement-breakpoint
CREATE INDEX "record_edits_tenant_record" ON "record_edits" USING btree ("tenant_id","record_id");--> statement-breakpoint
CREATE POLICY "record_edits_tenant_isolation" ON "record_edits" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (record_edits.collection_id is null or exists (select 1 from collections p where p.id = record_edits.collection_id)));