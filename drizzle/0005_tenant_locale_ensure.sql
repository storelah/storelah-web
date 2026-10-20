-- Converges every database on the same schema whatever migration history it has. A database that ran the earlier
-- 0003_captures_transcript_trgm (journal time 1792317357065, later renumbered 0004) records that time as its last
-- migration, so drizzle skips 0003_tenant_locale (an earlier time) and never adds the tenant locale columns. This adds
-- them when missing (a no-op where 0003 ran) and drops the trigram index that earlier migration made (the schema has
-- none: see 0004 and schema.ts captures).
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "currency" text DEFAULT 'MYR' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "time_zone" text DEFAULT 'Asia/Kuala_Lumpur' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "locale" text DEFAULT 'en-MY' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "locale_set_at" timestamp with time zone;--> statement-breakpoint
DROP INDEX IF EXISTS "captures_transcript_trgm";
