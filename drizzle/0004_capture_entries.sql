ALTER TABLE "captures" ADD COLUMN "entries" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "record_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
-- Carry single-record captures over to the list form.
UPDATE "captures" SET "entries" = jsonb_build_array("proposed") WHERE "proposed" <> '{}'::jsonb;--> statement-breakpoint
UPDATE "captures" SET "record_ids" = ARRAY["record_id"] WHERE "record_id" IS NOT NULL;
