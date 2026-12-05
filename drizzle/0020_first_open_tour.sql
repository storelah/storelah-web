-- When a user first finished or skipped the phone's first-open tour (round 93; schema.ts authUsers.tourSeenAt; POST /api/me/tour).
-- Nullable, no default: every existing account reads as "not seen yet" and is shown it once.
ALTER TABLE "auth_users" ADD COLUMN "tour_seen_at" timestamp with time zone;
