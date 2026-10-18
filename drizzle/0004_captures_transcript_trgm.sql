-- Memory for the capture pipeline (src/lib/ingest/memory.ts similarEntries): a person's past captures that read like a
-- new one, by trigram similarity (`transcript % $1`, ordered by similarity()). pg_trgm ships with Postgres; the GIN
-- index lets the `%` operator use it instead of scanning a tenant's captures.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "captures_transcript_trgm" ON "captures" USING gin ("transcript" gin_trgm_ops);
