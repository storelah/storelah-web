-- Baseline: the whole schema in one migration (squashed from the 0000-0030 chain on 2026-10-14). The part below the
-- generated DDL is hand-written: grants, roles, functions and triggers that schema.ts does not express. Data backfills
-- from the old chain were dropped on purpose (a fresh database has no data), including 0012's, which moved every
-- existing user onto the demo tenant and so let them see each other's data.
--
-- This file must stay schema-equal to the old chain at 0030_tenant_parent_checks: a database migrated with that chain
-- (production) adopts it by recording it as applied (scripts/migrate.ts) instead of running it. Schema changes go in
-- new migrations (0001 onwards), never in here. 0001 adds the one change the squash made, UNIQUE(auth_users.tenant_id).
--
-- app_user is cluster-wide, so it may already exist (another database on the same server): create it only if missing.
-- drizzle-kit generates a plain CREATE ROLE "app_user" here (entities.roles in drizzle.config.ts).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE "app_user";
  END IF;
END
$$;--> statement-breakpoint
CREATE TABLE "admin_audit" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"admin_id" text NOT NULL,
	"action" text NOT NULL,
	"target_user_id" text,
	"ip" text,
	"user_agent" text,
	"detail" jsonb
);
--> statement-breakpoint
CREATE TABLE "ai_usage_daily" (
	"day" date NOT NULL,
	"user_id" text,
	"tenant_id" uuid,
	"flow" text NOT NULL,
	"step" text NOT NULL,
	"model" text NOT NULL,
	"unit" text DEFAULT 'tokens' NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"quantity" numeric(20, 4) DEFAULT 0 NOT NULL,
	"cost" numeric(16, 8) DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"timed_calls" integer DEFAULT 0 NOT NULL,
	"duration_ms_sum" bigint DEFAULT 0 NOT NULL,
	"duration_ms_max" integer DEFAULT 0 NOT NULL,
	"latency_hist" bigint[] DEFAULT '{0,0,0,0,0,0,0,0,0,0,0,0}'::bigint[] NOT NULL,
	CONSTRAINT "ai_usage_daily_key" UNIQUE NULLS NOT DISTINCT("day","user_id","flow","step","model","unit")
);
--> statement-breakpoint
CREATE TABLE "ai_usage_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"request_id" uuid NOT NULL,
	"user_id" text,
	"tenant_id" uuid,
	"flow" text NOT NULL,
	"step" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"input_cost" numeric(16, 8) DEFAULT 0 NOT NULL,
	"output_cost" numeric(16, 8) DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"duration_ms" integer,
	"status" text DEFAULT 'ok' NOT NULL,
	"error" text,
	"payload" jsonb,
	"unit" text DEFAULT 'tokens' NOT NULL,
	"quantity" numeric(16, 4) DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "apps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"prompt" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"color" text,
	"themed" boolean DEFAULT true NOT NULL,
	"icon" text,
	"icon_color" text
);
--> statement-breakpoint
ALTER TABLE "apps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "auth_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth_users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"prerelease_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"role" text DEFAULT 'user' NOT NULL,
	"tenant_id" uuid,
	CONSTRAINT "auth_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "auth_verifications" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "captures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"media_key" text,
	"transcript" text DEFAULT '' NOT NULL,
	"decision" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"extraction" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"confidence" real DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"collection_id" uuid,
	"error" text,
	"timings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"entries" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"record_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"client_key" text,
	"app_id" uuid,
	"user_id" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stage" text,
	"stage_detail" jsonb
);
--> statement-breakpoint
ALTER TABLE "captures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"date_field_key" text,
	"record_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "collections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "components" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"type" text NOT NULL,
	"version" integer NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"config" jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "components" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"template_slug" text
);
--> statement-breakpoint
ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "deleted_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"data" jsonb NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"batch_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deleted_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"type" text NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fields" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "latency_daily" (
	"day" date NOT NULL,
	"user_id" text,
	"scope" text NOT NULL,
	"name" text NOT NULL,
	"samples" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"timed" integer DEFAULT 0 NOT NULL,
	"duration_ms_sum" bigint DEFAULT 0 NOT NULL,
	"duration_ms_max" integer DEFAULT 0 NOT NULL,
	"latency_hist" bigint[] DEFAULT '{0,0,0,0,0,0,0,0,0,0,0,0}'::bigint[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "latency_daily_key" UNIQUE NULLS NOT DISTINCT("day","user_id","scope","name")
);
--> statement-breakpoint
CREATE TABLE "model_usage" (
	"model" text PRIMARY KEY NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"exhausted_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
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
CREATE TABLE "records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" text DEFAULT 'form' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seq" integer DEFAULT 0 NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"tenant_id" uuid,
	"author_name" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"icon" text,
	"icon_color" text,
	"color" text,
	"spec" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"adopt_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"category" text DEFAULT 'other' NOT NULL,
	"starter" boolean DEFAULT false NOT NULL,
	"good_for" text DEFAULT '' NOT NULL,
	CONSTRAINT "templates_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user_activity_daily" (
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"active_seconds" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_activity_daily_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
CREATE TABLE "voice_conversations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text,
	"tenant_id" uuid,
	"room" text,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"turns" integer DEFAULT 0 NOT NULL,
	"asr_seconds_sent" numeric(12, 3) DEFAULT 0 NOT NULL,
	"asr_seconds_heard" numeric(12, 3) DEFAULT 0 NOT NULL,
	"tts_chars" integer DEFAULT 0 NOT NULL,
	"tts_cached_chars" integer DEFAULT 0 NOT NULL,
	"tts_audio_ms" integer DEFAULT 0 NOT NULL,
	"tts_provider" text DEFAULT '' NOT NULL,
	"llm_input_tokens" integer DEFAULT 0 NOT NULL,
	"llm_output_tokens" integer DEFAULT 0 NOT NULL,
	"jev_input_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(16, 8) DEFAULT 0 NOT NULL,
	"breakdown" jsonb DEFAULT '{"asr":0,"tts":0,"llmBuild":0,"llmIngest":0,"jev":0,"other":0}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"timed_turns" integer DEFAULT 0 NOT NULL,
	"turn_latency_ms_sum" bigint DEFAULT 0 NOT NULL,
	"turn_latency_ms_max" integer DEFAULT 0 NOT NULL,
	"turn_latency_hist" bigint[] DEFAULT '{0,0,0,0,0,0,0,0,0,0,0,0}'::bigint[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_audit" ADD CONSTRAINT "admin_audit_admin_id_auth_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_audit" ADD CONSTRAINT "admin_audit_target_user_id_auth_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_log" ADD CONSTRAINT "ai_usage_log_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apps" ADD CONSTRAINT "apps_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_accounts" ADD CONSTRAINT "auth_accounts_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_users" ADD CONSTRAINT "auth_users_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "components" ADD CONSTRAINT "components_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "components" ADD CONSTRAINT "components_app_id_apps_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deleted_records" ADD CONSTRAINT "deleted_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deleted_records" ADD CONSTRAINT "deleted_records_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fields" ADD CONSTRAINT "fields_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fields" ADD CONSTRAINT "fields_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "records" ADD CONSTRAINT "records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "records" ADD CONSTRAINT "records_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_activity_daily" ADD CONSTRAINT "user_activity_daily_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_conversations" ADD CONSTRAINT "voice_conversations_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_audit_at" ON "admin_audit" USING btree ("at");--> statement-breakpoint
CREATE INDEX "admin_audit_admin" ON "admin_audit" USING btree ("admin_id","at");--> statement-breakpoint
CREATE INDEX "ai_usage_daily_user_day" ON "ai_usage_daily" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX "ai_usage_log_at" ON "ai_usage_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "ai_usage_log_user_at" ON "ai_usage_log" USING btree ("user_id","at");--> statement-breakpoint
CREATE INDEX "ai_usage_log_flow_at" ON "ai_usage_log" USING btree ("flow","at");--> statement-breakpoint
CREATE INDEX "ai_usage_log_request" ON "ai_usage_log" USING btree ("request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "apps_tenant_slug" ON "apps" USING btree ("tenant_id","slug");--> statement-breakpoint
CREATE INDEX "auth_accounts_user" ON "auth_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_sessions_user" ON "auth_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "captures_tenant_created" ON "captures" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "captures_tenant_client_key" ON "captures" USING btree ("tenant_id","client_key");--> statement-breakpoint
CREATE INDEX "captures_processing" ON "captures" USING btree ("updated_at") WHERE status = 'processing';--> statement-breakpoint
CREATE UNIQUE INDEX "collections_app_key" ON "collections" USING btree ("app_id","key");--> statement-breakpoint
CREATE INDEX "components_app_position" ON "components" USING btree ("app_id","position");--> statement-breakpoint
CREATE INDEX "conversations_user_updated" ON "conversations" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "deleted_records_batch" ON "deleted_records" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "deleted_records_tenant_deleted" ON "deleted_records" USING btree ("tenant_id","deleted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "fields_collection_key" ON "fields" USING btree ("collection_id","key");--> statement-breakpoint
CREATE INDEX "latency_daily_user_day" ON "latency_daily" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX "rate_limits_expires" ON "rate_limits" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "records_collection_occurred" ON "records" USING btree ("collection_id","occurred_at","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "records_collection_seq" ON "records" USING btree ("collection_id","seq");--> statement-breakpoint
CREATE INDEX "records_data_gin" ON "records" USING gin ("data" jsonb_path_ops);--> statement-breakpoint
CREATE INDEX "templates_status_published" ON "templates" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "templates_tenant" ON "templates" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "user_activity_daily_day" ON "user_activity_daily" USING btree ("day");--> statement-breakpoint
CREATE INDEX "voice_conversations_user_started" ON "voice_conversations" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "voice_conversations_started" ON "voice_conversations" USING btree ("started_at");--> statement-breakpoint
CREATE POLICY "apps_tenant_isolation" ON "apps" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
CREATE POLICY "captures_tenant_isolation" ON "captures" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (captures.collection_id is null or exists (select 1 from collections p where p.id = captures.collection_id)));--> statement-breakpoint
CREATE POLICY "collections_tenant_isolation" ON "collections" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (collections.app_id is null or exists (select 1 from apps p where p.id = collections.app_id)));--> statement-breakpoint
CREATE POLICY "components_tenant_isolation" ON "components" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (components.app_id is null or exists (select 1 from apps p where p.id = components.app_id)));--> statement-breakpoint
CREATE POLICY "conversations_tenant_isolation" ON "conversations" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
CREATE POLICY "deleted_records_tenant_isolation" ON "deleted_records" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (deleted_records.collection_id is null or exists (select 1 from collections p where p.id = deleted_records.collection_id)));--> statement-breakpoint
CREATE POLICY "fields_tenant_isolation" ON "fields" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (fields.collection_id is null or exists (select 1 from collections p where p.id = fields.collection_id)));--> statement-breakpoint
CREATE POLICY "records_tenant_isolation" ON "records" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid and (records.collection_id is null or exists (select 1 from collections p where p.id = records.collection_id)));--> statement-breakpoint
CREATE POLICY "templates_read" ON "templates" AS PERMISSIVE FOR SELECT TO "app_user" USING (status = 'published' OR tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
CREATE POLICY "templates_insert" ON "templates" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
CREATE POLICY "templates_update" ON "templates" AS PERMISSIVE FOR UPDATE TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
CREATE POLICY "templates_delete" ON "templates" AS PERMISSIVE FOR DELETE TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
CREATE POLICY "tenants_self" ON "tenants" AS PERMISSIVE FOR SELECT TO "app_user" USING (id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint

-- ============================================================================================================
-- Hand-written below: not expressed in src/lib/db/schema.ts.
-- ============================================================================================================

-- Roles and grants (was 0001_grants). app_user is the role the application runs queries as (src/lib/db/client.ts
-- withTenant). It is NOT a superuser and does not bypass RLS, so the policies above apply to it.
ALTER ROLE "app_user" NOBYPASSRLS NOLOGIN;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO "app_user";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "app_user";--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "app_user";--> statement-breakpoint
-- The connecting user must be allowed to SET ROLE app_user inside a transaction.
GRANT "app_user" TO CURRENT_USER;--> statement-breakpoint

-- Payload CMS (was 0013_payload_schema). The admin dashboard at /admin lives in its own schema, "payload", and connects
-- as its own role, "payload_cms" (src/payload.config.ts sets role=payload_cms on every connection it opens). That role
-- owns the payload schema and has NO privileges on the app's tables in "public": even a bug or a compromise in the admin
-- dashboard cannot read or change users' apps, entries or captures. Payload's own migrations (src/payload/migrations)
-- run as that role too.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'payload_cms') THEN
    CREATE ROLE payload_cms NOLOGIN;
  END IF;
END
$$;--> statement-breakpoint
-- The app's own login may switch into payload_cms (that is how Payload connects), but not the other way round.
GRANT payload_cms TO CURRENT_USER;--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS payload AUTHORIZATION payload_cms;--> statement-breakpoint
-- No access to the app's data: revoke anything PUBLIC would otherwise hand down.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM payload_cms;--> statement-breakpoint
-- The app reads (and may add to) Payload-owned data such as model prices: tables payload_cms creates are readable and
-- writable by the app's login, never the reverse.
DO $$
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA payload TO %I', current_user);
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE payload_cms IN SCHEMA payload GRANT SELECT, INSERT, UPDATE ON TABLES TO %I', current_user);
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE payload_cms IN SCHEMA payload GRANT USAGE, SELECT ON SEQUENCES TO %I', current_user);
END
$$;--> statement-breakpoint

-- Global, owner-only tables (was 0029). rate_limits is written through the owner connection (src/lib/rate-limit.ts);
-- the grant on ALL TABLES above handed it to app_user, so take it back. The admin's usage tables (voice_conversations,
-- user_activity_daily, ai_usage_daily, latency_daily, was 0016-0018) keep app_user's grant and give payload_cms nothing,
-- as does templates (was 0023): the REVOKE ALL above covers payload_cms on every public table.
REVOKE ALL ON "rate_limits" FROM "app_user";--> statement-breakpoint
REVOKE ALL ON "rate_limits" FROM payload_cms;--> statement-breakpoint

-- Old waitlist (was 0022_waitlist and 0028_waitlist_to_payload). Not in schema.ts: the waitlist now lives in the Payload
-- admin (payload.waitlist). This table is only the bridge Payload's migration 20261012_100311_waitlist reads from: it
-- copies every row into payload.waitlist and then drops it, so it must exist here and be owned by payload_cms, exactly as
-- the old chain left it. After `pnpm release` (drizzle migrate, then payload migrate) it is gone.
CREATE TABLE "waitlist" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"source" text,
	"user_agent" text,
	"ip_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waitlist_email_unique" UNIQUE("email")
);--> statement-breakpoint
-- Owner-only: the default privileges above would hand it to app_user.
REVOKE ALL ON "waitlist" FROM "app_user";--> statement-breakpoint
REVOKE ALL ON "waitlist" FROM payload_cms;--> statement-breakpoint
REVOKE ALL ON SEQUENCE "waitlist_id_seq" FROM "app_user", payload_cms;--> statement-breakpoint
ALTER TABLE "waitlist" OWNER TO payload_cms;--> statement-breakpoint

-- Entry numbers (was 0003_record_seq, body from 0015_record_trash). Every insert path (form, voice, text, scripts) gets
-- the next number without passing it; the advisory lock serialises concurrent inserts into the same collection. A
-- restored entry (record-trash.ts) comes back with its own number; a new entry, or one whose number was taken while it
-- was deleted, gets the next one.
CREATE OR REPLACE FUNCTION "records_assign_seq"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW."collection_id"::text));
  IF NEW."seq" > 0 AND NOT EXISTS (SELECT 1 FROM "records" WHERE "collection_id" = NEW."collection_id" AND "seq" = NEW."seq") THEN
    RETURN NEW;
  END IF;
  SELECT coalesce(max("seq"), 0) + 1 INTO NEW."seq" FROM "records" WHERE "collection_id" = NEW."collection_id";
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "records_assign_seq" BEFORE INSERT ON "records" FOR EACH ROW EXECUTE FUNCTION "records_assign_seq"();--> statement-breakpoint

-- Entry dates (was 0007_record_dates). Parses a stored date value. 'YYYY-MM-DD' is a calendar day (midnight Kuala Lumpur
-- time); anything longer is an ISO datetime carrying its own offset. Unparseable text gives NULL, never an error.
CREATE OR REPLACE FUNCTION "record_ts"(raw text) RETURNS timestamptz LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF raw IS NULL OR raw = '' THEN RETURN NULL; END IF;
  IF length(raw) = 10 THEN RETURN (raw::date)::timestamp AT TIME ZONE 'Asia/Kuala_Lumpur'; END IF;
  RETURN raw::timestamptz;
EXCEPTION WHEN others THEN RETURN NULL;
END;
$$;--> statement-breakpoint
-- Every write path gets occurred_at without passing it: the value of the collection's date field, else the time the
-- entry was created.
CREATE OR REPLACE FUNCTION "records_set_occurred_at"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text;
BEGIN
  SELECT "date_field_key" INTO k FROM "collections" WHERE "id" = NEW."collection_id";
  NEW."occurred_at" := coalesce("record_ts"(NEW."data"->>k), NEW."created_at", now());
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "records_set_occurred_at" BEFORE INSERT OR UPDATE OF "data", "collection_id" ON "records" FOR EACH ROW EXECUTE FUNCTION "records_set_occurred_at"();--> statement-breakpoint

-- Latency histograms (was 0018_latency_rollup). Element-wise sum of two latency histograms (src/lib/usage/latency.ts),
-- for the upsert (a.hist + excluded.hist), and its aggregate for the reports. Missing elements count as 0. EXECUTE is
-- PUBLIC by default, so the app's login and the read-only pool can both call them.
CREATE OR REPLACE FUNCTION "usage_hist_add"(a bigint[], b bigint[]) RETURNS bigint[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(array_agg(coalesce(x, 0) + coalesce(y, 0) ORDER BY i), '{}'::bigint[])
  FROM unnest(a, b) WITH ORDINALITY AS u(x, y, i)
$$;--> statement-breakpoint
CREATE AGGREGATE "usage_hist_sum"(bigint[]) (SFUNC = "usage_hist_add", STYPE = bigint[], INITCOND = '{}');--> statement-breakpoint

-- Templates (was 0023_templates, guard body from 0025_template_starter). app_user may not set the adoption count, move
-- a template to another slug, backdate it or mark it a starter: on insert those start fresh, on update they keep their
-- old values. The owner (seeds, template_adopted below) is not held back.
CREATE OR REPLACE FUNCTION "templates_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      NEW."adopt_count" := 0;
      NEW."created_at" := now();
      NEW."starter" := false;
    ELSE
      NEW."adopt_count" := OLD."adopt_count";
      NEW."slug" := OLD."slug";
      NEW."created_at" := OLD."created_at";
      NEW."starter" := OLD."starter";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "templates_guard" BEFORE INSERT OR UPDATE ON "templates" FOR EACH ROW EXECUTE FUNCTION "templates_guard"();--> statement-breakpoint
-- Counts one adoption of a template the caller can see as published. SECURITY DEFINER: the adopter cannot update
-- someone else's row (or a default) under RLS, and this is the one change they may make to it.
CREATE OR REPLACE FUNCTION "template_adopted"(p_slug text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE "templates" SET "adopt_count" = "adopt_count" + 1 WHERE "slug" = p_slug AND "status" = 'published';
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "template_adopted"(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "template_adopted"(text) TO "app_user";--> statement-breakpoint

-- Product limits and a cached entry count per table (was 0026_record_count; src/lib/limits.ts). collections.record_count
-- is kept by triggers on records so an unfiltered count is one row read instead of count(*). The insert trigger also
-- refuses an entry past 10,000 per table, and fields/collections refuse more than 10 fields per table / 3 tables per
-- app. The app checks the same numbers first to answer with a friendly message; these are the backstop for every path.
--
-- Insert: +1, and over the limit refuses the entry. Runs AFTER each row, so a multi-row insert sees every earlier row's
-- +1, and ON CONFLICT DO NOTHING rows that were skipped never count. The UPDATE takes the collection row's lock, so
-- concurrent inserts into one table queue here. SECURITY DEFINER: runs as the owner, so collections_guard lets it write
-- record_count.
CREATE OR REPLACE FUNCTION "records_count_insert"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n integer;
BEGIN
  UPDATE "collections" SET "record_count" = "record_count" + 1 WHERE "id" = NEW."collection_id" RETURNING "record_count" INTO n;
  IF n > 10000 THEN
    RAISE EXCEPTION 'This table is full: 10,000 entries max' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_per_table_limit';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "records_count_insert" AFTER INSERT ON "records" FOR EACH ROW EXECUTE FUNCTION "records_count_insert"();--> statement-breakpoint
-- Delete: one UPDATE per table touched, however many rows the statement removed (bulk deletes, collection cascades).
CREATE OR REPLACE FUNCTION "records_count_delete"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE "collections" c SET "record_count" = greatest(0, c."record_count" - d.cnt)
  FROM (SELECT "collection_id", count(*)::integer AS cnt FROM old_rows GROUP BY "collection_id") d
  WHERE c."id" = d."collection_id";
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "records_count_delete" AFTER DELETE ON "records" REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION "records_count_delete"();--> statement-breakpoint
-- An entry moved to another table (no app path does this today; delete + insert is used): -1 there, +1 here, limit.
CREATE OR REPLACE FUNCTION "records_count_move"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n integer;
BEGIN
  UPDATE "collections" SET "record_count" = greatest(0, "record_count" - 1) WHERE "id" = OLD."collection_id";
  UPDATE "collections" SET "record_count" = "record_count" + 1 WHERE "id" = NEW."collection_id" RETURNING "record_count" INTO n;
  IF n > 10000 THEN
    RAISE EXCEPTION 'This table is full: 10,000 entries max' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_per_table_limit';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "records_count_move" AFTER UPDATE OF "collection_id" ON "records" FOR EACH ROW WHEN (OLD."collection_id" IS DISTINCT FROM NEW."collection_id") EXECUTE FUNCTION "records_count_move"();--> statement-breakpoint
-- app_user never sets the count: a new table starts at 0 and an update keeps the trigger-kept value.
CREATE OR REPLACE FUNCTION "collections_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      NEW."record_count" := 0;
    ELSE
      NEW."record_count" := OLD."record_count";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "collections_guard" BEFORE INSERT OR UPDATE ON "collections" FOR EACH ROW EXECUTE FUNCTION "collections_guard"();--> statement-breakpoint
-- At most 3 tables per app. A BEFORE ROW trigger sees the rows an earlier part of the same statement inserted.
CREATE OR REPLACE FUNCTION "collections_limit"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM "collections" WHERE "app_id" = NEW."app_id") >= 3 THEN
    RAISE EXCEPTION 'An app can have at most 3 tables' USING ERRCODE = 'check_violation', CONSTRAINT = 'tables_per_app_limit';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "collections_limit" BEFORE INSERT ON "collections" FOR EACH ROW EXECUTE FUNCTION "collections_limit"();--> statement-breakpoint
-- At most 10 fields per table.
CREATE OR REPLACE FUNCTION "fields_limit"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM "fields" WHERE "collection_id" = NEW."collection_id") >= 10 THEN
    RAISE EXCEPTION 'A table can have at most 10 fields' USING ERRCODE = 'check_violation', CONSTRAINT = 'fields_per_table_limit';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "fields_limit" BEFORE INSERT ON "fields" FOR EACH ROW EXECUTE FUNCTION "fields_limit"();
