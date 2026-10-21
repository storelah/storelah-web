-- A field's context (fields.description, the line the capture's EXTRACT model fills the field from) is mandatory. Every
-- write path writes one (the build's blueprint schema, templates, addField and PATCH .../fields/[fieldId], which write
-- one with src/lib/ai/field-context.ts when the person leaves it blank), so the empty default goes and a check refuses
-- an empty one. NOT VALID: rows from before keep their empty context until ensureFieldContexts fills them, and only new
-- or changed rows are checked. Guarded, so a database that already has the constraint is left as it is.
ALTER TABLE "fields" ALTER COLUMN "description" DROP DEFAULT;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fields_description_nonempty' AND conrelid = 'public.fields'::regclass) THEN
    ALTER TABLE "fields" ADD CONSTRAINT "fields_description_nonempty" CHECK ("fields"."description" <> '') NOT VALID;
  END IF;
END $$;
