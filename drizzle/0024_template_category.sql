-- What a template is for (TEMPLATE_CATEGORIES in src/lib/db/schema.ts): the filter chips on /templates and /build.
-- Existing rows start as 'other'; pnpm templates:seed sets the defaults' own.
ALTER TABLE "templates" ADD COLUMN "category" text DEFAULT 'other' NOT NULL;
