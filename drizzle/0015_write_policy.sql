ALTER TABLE "collections" ADD COLUMN "write_policy" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "schema_locked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "signed_field_key" text;--> statement-breakpoint
-- Triggers are not in schema.ts. The backstop behind packages/shared/src/records/write-policy.ts, on every role: it stops
-- forgetful code, not malicious SQL. withTenant(id, fn, { actor }) sets app.write_actor for its transaction, and no actor
-- counts as speech. A setting read after its transaction ended is '', not null. A foreign key's cascade runs nested
-- (pg_trigger_depth above 1), so deleting an app or an account takes everything with it. Old tables are open and pass.
CREATE OR REPLACE FUNCTION "records_write_guard"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  actor text := coalesce(nullif(current_setting('app.write_actor', true), ''), 'speech');
  written "records"%ROWTYPE;
  rules record;
  signed jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN written := OLD; ELSE written := NEW; END IF;
  IF pg_trigger_depth() > 1 THEN RETURN written; END IF;

  IF TG_OP = 'UPDATE' AND NEW."source" IS DISTINCT FROM OLD."source" THEN
    RAISE EXCEPTION 'An entry''s source can''t change' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_source_fixed';
  END IF;
  IF TG_OP = 'INSERT' AND NEW."source" = 'app' AND actor <> 'app' THEN
    RAISE EXCEPTION 'Only the app adds an app row' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_source_fixed';
  END IF;

  -- A locked table's rows are the app's alone, whatever their source, and a row can't change table to get out of one.
  IF actor <> 'app' AND TG_OP = 'UPDATE' AND NEW."collection_id" IS DISTINCT FROM OLD."collection_id"
    AND (SELECT "write_policy" FROM "collections" WHERE "id" = OLD."collection_id") = 'locked' THEN
    RAISE EXCEPTION 'A locked table is written by the app' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_locked_table';
  END IF;
  SELECT "write_policy", "date_field_key", "signed_field_key" INTO rules FROM "collections" WHERE "id" = written."collection_id";
  IF rules."write_policy" = 'locked' THEN
    IF actor <> 'app' THEN
      RAISE EXCEPTION 'A locked table is written by the app' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_locked_table';
    END IF;
    RETURN written;
  END IF;

  -- An app row on an open table stays. The app may move its date, which is what the calendar's moveStart writes.
  IF TG_OP = 'DELETE' AND OLD."source" = 'app' THEN
    RAISE EXCEPTION 'An app row can''t be deleted' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_app_row';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."source" = 'app' AND (
    actor <> 'app'
    OR NEW."collection_id" IS DISTINCT FROM OLD."collection_id"
    OR NEW."data" - coalesce(rules."date_field_key", '') IS DISTINCT FROM OLD."data" - coalesce(rules."date_field_key", '')
  ) THEN
    RAISE EXCEPTION 'Only the app moves an app row''s date, and nothing else about it changes' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_app_row';
  END IF;

  -- Speech can't store a negative, but can edit another field of a row that already holds one.
  IF actor = 'speech' AND TG_OP <> 'DELETE' AND rules."signed_field_key" IS NOT NULL THEN
    signed := NEW."data" -> rules."signed_field_key";
    IF (CASE WHEN jsonb_typeof(signed) = 'number' THEN (signed #>> '{}')::numeric < 0 ELSE false END)
      AND (TG_OP = 'INSERT' OR signed IS DISTINCT FROM OLD."data" -> rules."signed_field_key") THEN
      RAISE EXCEPTION 'Speech can''t store a negative amount' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_signed_value';
    END IF;
  END IF;
  RETURN written;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "records_write_guard" BEFORE INSERT OR UPDATE OR DELETE ON "records" FOR EACH ROW EXECUTE FUNCTION "records_write_guard"();--> statement-breakpoint
-- A locked schema's columns change only as the app, so Setup can insert its tables' fields.
CREATE OR REPLACE FUNCTION "fields_guard"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  written "fields"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN written := OLD; ELSE written := NEW; END IF;
  IF pg_trigger_depth() = 1
    AND coalesce(nullif(current_setting('app.write_actor', true), ''), 'speech') <> 'app'
    AND EXISTS (SELECT 1 FROM "collections" WHERE "id" = written."collection_id" AND "schema_locked") THEN
    RAISE EXCEPTION 'This table''s columns are set by its template' USING ERRCODE = 'check_violation', CONSTRAINT = 'fields_schema_locked';
  END IF;
  RETURN written;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "fields_guard" BEFORE INSERT OR UPDATE OR DELETE ON "fields" FOR EACH ROW EXECUTE FUNCTION "fields_guard"();
