-- When the person recorded or typed a capture, as the client's outbox says (schema.ts captures.recordedAt; clamped by
-- the capture route). Nullable, no default: existing captures and the voice agent's read as created_at.
ALTER TABLE "captures" ADD COLUMN "recorded_at" timestamp with time zone;