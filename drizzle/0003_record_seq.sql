ALTER TABLE "records" ADD COLUMN "seq" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Number existing entries per collection, oldest first.
UPDATE "records" r SET "seq" = n.rn
FROM (SELECT "id", row_number() OVER (PARTITION BY "collection_id" ORDER BY "created_at", "id") AS rn FROM "records") n
WHERE r."id" = n."id";--> statement-breakpoint
CREATE UNIQUE INDEX "records_collection_seq" ON "records" USING btree ("collection_id","seq");--> statement-breakpoint
-- Every insert path (form, voice, text, scripts) gets the next number without passing it.
-- The advisory lock serialises concurrent inserts into the same collection.
CREATE FUNCTION "records_assign_seq"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW."collection_id"::text));
  SELECT coalesce(max("seq"), 0) + 1 INTO NEW."seq" FROM "records" WHERE "collection_id" = NEW."collection_id";
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "records_assign_seq" BEFORE INSERT ON "records" FOR EACH ROW EXECUTE FUNCTION "records_assign_seq"();
