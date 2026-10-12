-- Product limits (src/lib/limits.ts) and a cached entry count per table.
--
-- collections.record_count: how many live records the table holds, kept by triggers on records so an unfiltered
-- count is one row read instead of count(*). The insert trigger also refuses an entry past 10,000 per table
-- (MAX_ROWS_PER_TABLE), and fields/collections refuse more than 10 fields per table / 3 tables per app. Tables and
-- apps already over a limit keep everything they have; they just cannot grow. The app checks the same numbers first
-- to answer with a friendly message; these are the backstop for every path (form, capture, restore, voice agent).
ALTER TABLE "collections" ADD COLUMN "record_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "collections" c SET "record_count" = n.cnt
FROM (SELECT "collection_id", count(*)::integer AS cnt FROM "records" GROUP BY "collection_id") n
WHERE c."id" = n."collection_id";--> statement-breakpoint
-- Insert: +1, and over the limit refuses the entry. Runs AFTER each row, so a multi-row insert sees every earlier
-- row's +1, and ON CONFLICT DO NOTHING rows that were skipped never count. The UPDATE takes the collection row's lock,
-- so concurrent inserts into one table queue here and each sees the count the one before it left.
-- SECURITY DEFINER: runs as the owner, so app_user's guard below lets it write record_count.
CREATE FUNCTION "records_count_insert"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
CREATE FUNCTION "records_count_delete"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE "collections" c SET "record_count" = greatest(0, c."record_count" - d.cnt)
  FROM (SELECT "collection_id", count(*)::integer AS cnt FROM old_rows GROUP BY "collection_id") d
  WHERE c."id" = d."collection_id";
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "records_count_delete" AFTER DELETE ON "records" REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION "records_count_delete"();--> statement-breakpoint
-- An entry moved to another table (no app path does this today; delete + insert is used): -1 there, +1 here, limit.
CREATE FUNCTION "records_count_move"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
CREATE FUNCTION "collections_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE FUNCTION "collections_limit"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM "collections" WHERE "app_id" = NEW."app_id") >= 3 THEN
    RAISE EXCEPTION 'An app can have at most 3 tables' USING ERRCODE = 'check_violation', CONSTRAINT = 'tables_per_app_limit';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "collections_limit" BEFORE INSERT ON "collections" FOR EACH ROW EXECUTE FUNCTION "collections_limit"();--> statement-breakpoint
-- At most 10 fields per table.
CREATE FUNCTION "fields_limit"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM "fields" WHERE "collection_id" = NEW."collection_id") >= 10 THEN
    RAISE EXCEPTION 'A table can have at most 10 fields' USING ERRCODE = 'check_violation', CONSTRAINT = 'fields_per_table_limit';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "fields_limit" BEFORE INSERT ON "fields" FOR EACH ROW EXECUTE FUNCTION "fields_limit"();
