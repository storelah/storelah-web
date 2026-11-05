-- A template's story and its things to say (schema.ts templates; src/lib/templates/defaults.ts): its page tells the
-- story in place of good_for and lists the examples under "Say it like this". Only scripts/templates-seed.ts writes
-- them, for Storelah's featured templates; every other row keeps the empty defaults and its page falls back to
-- good_for, then the description.
ALTER TABLE "templates" ADD COLUMN "story" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "templates" ADD COLUMN "examples" text[] DEFAULT '{}'::text[] NOT NULL;