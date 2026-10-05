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
ALTER TABLE "deleted_records" ADD CONSTRAINT "deleted_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deleted_records" ADD CONSTRAINT "deleted_records_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deleted_records_batch" ON "deleted_records" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "deleted_records_tenant_deleted" ON "deleted_records" USING btree ("tenant_id","deleted_at");--> statement-breakpoint
CREATE POLICY "deleted_records_tenant_isolation" ON "deleted_records" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
-- A restored entry (record-trash.ts) comes back with its own number. A new entry, or one whose number was taken
-- while it was deleted, gets the next one as before.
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
-- Components are now drawn in position order and rearranged by dragging. Until now summary cards were always drawn
-- first; number them first so every page looks exactly as it did.
UPDATE "components" c SET "position" = n.rn
FROM (SELECT "id", row_number() OVER (PARTITION BY "app_id" ORDER BY ("type" <> 'summary_card'), "position", "created_at") - 1 AS rn FROM "components") n
WHERE c."id" = n."id";
