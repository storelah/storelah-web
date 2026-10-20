-- Memory for the capture pipeline (src/lib/ingest/memory.ts similarEntries): a person's past captures that read like a
-- new one, by trigram similarity (`transcript % $1`, ordered by similarity()). pg_trgm ships with Postgres.
-- No trigram index on captures.transcript: under RLS the planner cannot use one (pg_trgm's `%` is not leakproof, so the
-- tenant policy filters first), so the lookup scans the tenant's own captures under its statement_timeout and the
-- memory budget (CAPTURE_MEMORY_BUDGET_MS). (Comment only; the statement below is unchanged.)
CREATE EXTENSION IF NOT EXISTS pg_trgm;
