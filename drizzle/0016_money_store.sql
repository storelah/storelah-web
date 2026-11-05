CREATE TABLE "notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"record_id" uuid,
	"actor" text NOT NULL,
	"dedupe_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "repeat_postings" (
	"record_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"natural" date NOT NULL,
	"kind" text NOT NULL,
	"of_record" uuid
);
--> statement-breakpoint
ALTER TABLE "repeat_postings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "repeat_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"day" text NOT NULL,
	"starts_pay_month" boolean DEFAULT false NOT NULL,
	"steps" jsonb NOT NULL,
	"until" date,
	"next_natural" date,
	"next_due" date,
	"held_reason" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"retry_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "repeat_sources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "apps" ADD COLUMN "config" jsonb;--> statement-breakpoint
ALTER TABLE "apps" ADD COLUMN "engine_state" jsonb;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repeat_postings" ADD CONSTRAINT "repeat_postings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repeat_postings" ADD CONSTRAINT "repeat_postings_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repeat_postings" ADD CONSTRAINT "repeat_postings_source_id_repeat_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."repeat_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repeat_sources" ADD CONSTRAINT "repeat_sources_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repeat_sources" ADD CONSTRAINT "repeat_sources_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notices_tenant_created" ON "notices" USING btree ("tenant_id","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "notices_dedupe" ON "notices" USING btree ("app_id","dedupe_key") WHERE "notices"."dedupe_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "repeat_postings_one_row" ON "repeat_postings" USING btree ("source_id","natural") WHERE "repeat_postings"."kind" = 'repeat';--> statement-breakpoint
CREATE INDEX "repeat_postings_app" ON "repeat_postings" USING btree ("app_id");--> statement-breakpoint
CREATE UNIQUE INDEX "repeat_sources_active_name" ON "repeat_sources" USING btree ("app_id","name_key") WHERE "repeat_sources"."until" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "repeat_sources_active_starter" ON "repeat_sources" USING btree ("app_id") WHERE "repeat_sources"."starts_pay_month" and "repeat_sources"."until" is null;--> statement-breakpoint
CREATE INDEX "repeat_sources_next_due" ON "repeat_sources" USING btree ("next_due") WHERE "repeat_sources"."next_due" is not null;--> statement-breakpoint
CREATE POLICY "notices_tenant_isolation" ON "notices" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (notices.app_id is null or exists (select 1 from apps p where p.id = notices.app_id)));--> statement-breakpoint
CREATE POLICY "repeat_postings_tenant_isolation" ON "repeat_postings" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (repeat_postings.app_id is null or exists (select 1 from apps p where p.id = repeat_postings.app_id)) and (repeat_postings.source_id is null or exists (select 1 from repeat_sources p where p.id = repeat_postings.source_id)));--> statement-breakpoint
CREATE POLICY "repeat_sources_tenant_isolation" ON "repeat_sources" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (repeat_sources.app_id is null or exists (select 1 from apps p where p.id = repeat_sources.app_id)));