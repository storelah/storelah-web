-- The tenant's locale profile (schema.ts tenants; src/lib/ingest/locale.ts): currency (ISO 4217), time zone (IANA) and
-- locale (BCP 47), on the defaults until the first capture's device locale is adopted (locale_set_at stays null until then).
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "currency" text DEFAULT 'MYR' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "time_zone" text DEFAULT 'Asia/Kuala_Lumpur' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "locale" text DEFAULT 'en-MY' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "locale_set_at" timestamp with time zone;