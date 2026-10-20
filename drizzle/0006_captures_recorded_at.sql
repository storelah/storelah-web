-- When the person recorded or typed a capture, as the client's outbox says (schema.ts captures.recordedAt; clamped by
-- the capture route, src/lib/route-checks.ts recordedAtForLocate). Used only for the locate window. Nullable, no
-- default: existing captures and the voice agent's read as created_at.
-- IF NOT EXISTS: a database that ran this branch's earlier 0003_captures_recorded_at (journal time 1792405015680,
-- renumbered 0006 after main's 0003 to 0005) already has the column; there this is a no-op.
ALTER TABLE "captures" ADD COLUMN IF NOT EXISTS "recorded_at" timestamp with time zone;
--> statement-breakpoint
-- A database that ran the earlier 0003_captures_recorded_at has a later journal time than main's 0004, so drizzle skips
-- 0004's pg_trgm; ensured here too (idempotent).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
