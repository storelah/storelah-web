-- Model prices moved to the Payload admin (payload.ai_models, created by Payload's own migrations); the app reads them there.
-- Production had no data in this table; pnpm models:seed fills the new one on start.
DROP TABLE "ai_models" CASCADE;
