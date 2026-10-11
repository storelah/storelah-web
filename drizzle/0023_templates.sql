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
	CONSTRAINT "templates_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "templates_status_published" ON "templates" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "templates_tenant" ON "templates" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "templates_read" ON "templates" AS PERMISSIVE FOR SELECT TO "app_user" USING (status = 'published' OR tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
CREATE POLICY "templates_insert" ON "templates" AS PERMISSIVE FOR INSERT TO "app_user" WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
CREATE POLICY "templates_update" ON "templates" AS PERMISSIVE FOR UPDATE TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
CREATE POLICY "templates_delete" ON "templates" AS PERMISSIVE FOR DELETE TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
-- Same grants as the other tenant tables (0001_grants.sql); RLS above decides which rows. payload_cms gets nothing.
GRANT SELECT, INSERT, UPDATE, DELETE ON "templates" TO "app_user";--> statement-breakpoint
REVOKE ALL ON "templates" FROM payload_cms;--> statement-breakpoint
-- app_user may not set the adoption count, move a template to another slug or backdate it: on insert those start
-- fresh, on update they keep their old values. The owner (seeds, template_adopted below) is not held back.
CREATE OR REPLACE FUNCTION "templates_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      NEW."adopt_count" := 0;
      NEW."created_at" := now();
    ELSE
      NEW."adopt_count" := OLD."adopt_count";
      NEW."slug" := OLD."slug";
      NEW."created_at" := OLD."created_at";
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
GRANT EXECUTE ON FUNCTION "template_adopted"(text) TO "app_user";
