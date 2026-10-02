DROP INDEX "records_collection_created";--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "date_field_key" text;--> statement-breakpoint
ALTER TABLE "records" ADD COLUMN "occurred_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "records_collection_occurred" ON "records" USING btree ("collection_id","occurred_at","seq");--> statement-breakpoint
-- Parses a stored date value. 'YYYY-MM-DD' is a calendar day (midnight Kuala Lumpur time);
-- anything longer is an ISO datetime carrying its own offset. Unparseable text gives NULL, never an error.
CREATE FUNCTION "record_ts"(raw text) RETURNS timestamptz LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF raw IS NULL OR raw = '' THEN RETURN NULL; END IF;
  IF length(raw) = 10 THEN RETURN (raw::date)::timestamp AT TIME ZONE 'Asia/Kuala_Lumpur'; END IF;
  RETURN raw::timestamptz;
EXCEPTION WHEN others THEN RETURN NULL;
END;
$$;--> statement-breakpoint
-- Every write path (form, voice, text, scripts) gets occurred_at without passing it:
-- the value of the collection's date field, else the time the entry was created.
CREATE FUNCTION "records_set_occurred_at"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text;
BEGIN
  SELECT "date_field_key" INTO k FROM "collections" WHERE "id" = NEW."collection_id";
  NEW."occurred_at" := coalesce("record_ts"(NEW."data"->>k), NEW."created_at", now());
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "records_set_occurred_at" BEFORE INSERT OR UPDATE OF "data", "collection_id" ON "records" FOR EACH ROW EXECUTE FUNCTION "records_set_occurred_at"();--> statement-breakpoint
-- Existing collections: the date field is the date/datetime field that defaults to now, else the first one by position.
UPDATE "collections" c SET "date_field_key" = (
  SELECT f."key" FROM "fields" f WHERE f."collection_id" = c."id" AND f."type" IN ('date', 'datetime')
  ORDER BY (f."options"->>'defaultNow' = 'true') DESC NULLS LAST, f."position", f."key" LIMIT 1
);--> statement-breakpoint
UPDATE "records" r SET "occurred_at" = coalesce("record_ts"(r."data"->>c."date_field_key"), r."created_at")
FROM "collections" c WHERE c."id" = r."collection_id";--> statement-breakpoint
-- No field is mandatory any more: a value that was not given is stored as null.
UPDATE "fields" SET "required" = false WHERE "required";
