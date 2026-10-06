CREATE TABLE "ai_usage_daily" (
	"day" date NOT NULL,
	"user_id" text,
	"tenant_id" uuid,
	"flow" text NOT NULL,
	"step" text NOT NULL,
	"model" text NOT NULL,
	"unit" text DEFAULT 'tokens' NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"quantity" numeric(20, 4) DEFAULT 0 NOT NULL,
	"cost" numeric(16, 8) DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_daily_key" UNIQUE NULLS NOT DISTINCT("day","user_id","flow","step","model","unit")
);
--> statement-breakpoint
ALTER TABLE "voice_conversations" ALTER COLUMN "breakdown" SET DEFAULT '{"asr":0,"tts":0,"llmBuild":0,"llmIngest":0,"jev":0,"other":0}'::jsonb;--> statement-breakpoint
ALTER TABLE "voice_conversations" ADD COLUMN "lines" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE INDEX "ai_usage_daily_user_day" ON "ai_usage_daily" USING btree ("user_id","day");--> statement-breakpoint
-- Same access as ai_usage_log and voice_conversations (0016): app_user may use it, payload_cms gets nothing (0013); the
-- admin's views read it through the read-only owner pool (src/lib/db/read.ts).
GRANT SELECT, INSERT, UPDATE, DELETE ON "ai_usage_daily" TO "app_user";--> statement-breakpoint
REVOKE ALL ON "ai_usage_daily" FROM payload_cms;--> statement-breakpoint
-- Backfill, once: every call logged so far, rolled up per Kuala Lumpur day, so no history is lost when the reports
-- switch to the rollup and the per-call log becomes a bounded debug log. The table is new, so nothing can conflict.
INSERT INTO "ai_usage_daily" ("day", "user_id", "tenant_id", "flow", "step", "model", "unit", "calls", "errors", "input_tokens", "output_tokens", "quantity", "cost", "currency", "updated_at")
SELECT
  ("at" AT TIME ZONE 'Asia/Kuala_Lumpur')::date,
  "user_id",
  (array_agg("tenant_id" ORDER BY "at" DESC) FILTER (WHERE "tenant_id" IS NOT NULL))[1],
  "flow", "step", "model", "unit",
  count(*),
  count(*) FILTER (WHERE "status" = 'error'),
  sum("input_tokens"),
  sum("output_tokens"),
  sum("quantity"),
  sum("input_cost" + "output_cost"),
  mode() WITHIN GROUP (ORDER BY "currency"),
  max("at")
FROM "ai_usage_log"
GROUP BY 1, "user_id", "flow", "step", "model", "unit";--> statement-breakpoint
-- Existing conversations: the breakdown's single "llm" becomes llmIngest (every voice call is flow ingest), and their
-- per (step, model, unit) lines are rolled up from the log rows they billed.
UPDATE "voice_conversations" vc SET
  "breakdown" = jsonb_build_object(
    'asr', coalesce((vc."breakdown" ->> 'asr')::numeric, 0),
    'tts', coalesce((vc."breakdown" ->> 'tts')::numeric, 0),
    'llmBuild', coalesce((vc."breakdown" ->> 'llmBuild')::numeric, 0),
    'llmIngest', coalesce((vc."breakdown" ->> 'llmIngest')::numeric, (vc."breakdown" ->> 'llm')::numeric, 0),
    'jev', coalesce((vc."breakdown" ->> 'jev')::numeric, 0),
    'other', coalesce((vc."breakdown" ->> 'other')::numeric, 0)
  ),
  "lines" = coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'step', x."step", 'model', x."model", 'unit', x."unit", 'calls', x."calls",
      'inputTokens', x."input_tokens", 'outputTokens', x."output_tokens", 'quantity', x."quantity", 'costUsd', x."cost"
    ) ORDER BY x."cost" DESC, x."step", x."model")
    FROM (
      SELECT "step", "model", "unit", count(*) AS "calls", sum("input_tokens") AS "input_tokens", sum("output_tokens") AS "output_tokens",
        sum("quantity") AS "quantity", round(sum("input_cost" + "output_cost"), 8) AS "cost"
      FROM "ai_usage_log" WHERE "request_id" = vc."id"
      GROUP BY "step", "model", "unit"
    ) x
  ), '[]'::jsonb);
