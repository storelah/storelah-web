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
CREATE TABLE "ai_models" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text DEFAULT 'dashscope' NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"input_price_per_mtok" numeric(14, 6) DEFAULT 0 NOT NULL,
	"output_price_per_mtok" numeric(14, 6) DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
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
	"payload" jsonb
);
--> statement-breakpoint
ALTER TABLE "auth_users" ADD COLUMN "role" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_users" ADD COLUMN "tenant_id" uuid;--> statement-breakpoint
ALTER TABLE "admin_audit" ADD CONSTRAINT "admin_audit_admin_id_auth_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_audit" ADD CONSTRAINT "admin_audit_target_user_id_auth_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_log" ADD CONSTRAINT "ai_usage_log_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_audit_at" ON "admin_audit" USING btree ("at");--> statement-breakpoint
CREATE INDEX "admin_audit_admin" ON "admin_audit" USING btree ("admin_id","at");--> statement-breakpoint
CREATE INDEX "ai_usage_log_at" ON "ai_usage_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "ai_usage_log_user_at" ON "ai_usage_log" USING btree ("user_id","at");--> statement-breakpoint
CREATE INDEX "ai_usage_log_flow_at" ON "ai_usage_log" USING btree ("flow","at");--> statement-breakpoint
CREATE INDEX "ai_usage_log_request" ON "ai_usage_log" USING btree ("request_id");--> statement-breakpoint
ALTER TABLE "auth_users" ADD CONSTRAINT "auth_users_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Users that existed before per-user workspaces keep the shared tenant they have been using, with all its data.
-- Guarded: a no-op if that tenant does not exist, so the migration can never fail on the foreign key.
UPDATE "auth_users" SET "tenant_id" = '00000000-0000-4000-8000-000000000001'
WHERE "tenant_id" IS NULL AND EXISTS (SELECT 1 FROM "tenants" WHERE "id" = '00000000-0000-4000-8000-000000000001');
