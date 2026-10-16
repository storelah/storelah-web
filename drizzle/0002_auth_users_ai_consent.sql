-- When a user agreed to AI processing (schema.ts, authUsers.aiConsentAt; POST /api/me/consent). Nullable, no default:
-- every existing user reads as "not asked yet" and the app asks once.
ALTER TABLE "auth_users" ADD COLUMN "ai_consent_at" timestamp with time zone;
