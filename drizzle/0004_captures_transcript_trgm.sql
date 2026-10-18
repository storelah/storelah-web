-- Memory for the capture pipeline (src/lib/ingest/memory.ts similarEntries): a person's past captures that read like a
-- new one, by trigram similarity (`transcript % $1`, ordered by similarity()). pg_trgm ships with Postgres.
-- The GIN index on captures.transcript (schema.ts captures_transcript_trgm, in this migration's snapshot) is NOT built
-- here: drizzle runs every pending migration in one transaction, so a plain CREATE INDEX would block capture inserts
-- for the whole build and keep the locks of the migrations before it (0003's ALTER TABLE tenants) until then.
-- scripts/migrate.ts builds it after this transaction, CONCURRENTLY (scripts/migrate-plan.ts CONCURRENT_INDEXES).
-- Until it exists the `%` lookup scans the tenant's captures, under the memory budget (CAPTURE_MEMORY_BUDGET_MS).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
