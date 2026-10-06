CREATE TABLE "latency_daily" (
	"day" date NOT NULL,
	"user_id" text,
	"scope" text NOT NULL,
	"name" text NOT NULL,
	"samples" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"timed" integer DEFAULT 0 NOT NULL,
	"duration_ms_sum" bigint DEFAULT 0 NOT NULL,
	"duration_ms_max" integer DEFAULT 0 NOT NULL,
	"latency_hist" bigint[] DEFAULT '{0,0,0,0,0,0,0,0,0,0,0,0}'::bigint[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "latency_daily_key" UNIQUE NULLS NOT DISTINCT("day","user_id","scope","name")
);
--> statement-breakpoint
ALTER TABLE "ai_usage_daily" ADD COLUMN "timed_calls" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage_daily" ADD COLUMN "duration_ms_sum" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage_daily" ADD COLUMN "duration_ms_max" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage_daily" ADD COLUMN "latency_hist" bigint[] DEFAULT '{0,0,0,0,0,0,0,0,0,0,0,0}'::bigint[] NOT NULL;--> statement-breakpoint
ALTER TABLE "voice_conversations" ADD COLUMN "timed_turns" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "voice_conversations" ADD COLUMN "turn_latency_ms_sum" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "voice_conversations" ADD COLUMN "turn_latency_ms_max" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "voice_conversations" ADD COLUMN "turn_latency_hist" bigint[] DEFAULT '{0,0,0,0,0,0,0,0,0,0,0,0}'::bigint[] NOT NULL;--> statement-breakpoint
CREATE INDEX "latency_daily_user_day" ON "latency_daily" USING btree ("user_id","day");--> statement-breakpoint
-- Element-wise sum of two latency histograms (src/lib/usage/latency.ts), for the upsert (a.hist + excluded.hist), and
-- its aggregate for the reports (sum of a period's rows). Missing elements count as 0. Owned by the migration's role;
-- EXECUTE is PUBLIC by default, so the app's login and the read-only pool can both call them.
CREATE OR REPLACE FUNCTION "usage_hist_add"(a bigint[], b bigint[]) RETURNS bigint[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(array_agg(coalesce(x, 0) + coalesce(y, 0) ORDER BY i), '{}'::bigint[])
  FROM unnest(a, b) WITH ORDINALITY AS u(x, y, i)
$$;--> statement-breakpoint
CREATE AGGREGATE "usage_hist_sum"(bigint[]) (SFUNC = "usage_hist_add", STYPE = bigint[], INITCOND = '{}');--> statement-breakpoint
-- Same access as ai_usage_daily (0017): app_user may use it, payload_cms gets nothing (0013); the admin's views read it
-- through the read-only owner pool (src/lib/db/read.ts).
GRANT SELECT, INSERT, UPDATE, DELETE ON "latency_daily" TO "app_user";--> statement-breakpoint
REVOKE ALL ON "latency_daily" FROM payload_cms;--> statement-breakpoint
-- Backfill, once: the latency of every call the debug log kept, onto its rollup row. Not timed (as the queue now logs
-- them with no duration): the voice agent's per-minute ASR / TTS billing checkpoints (step asr / tts billed in seconds
-- or characters; their duration was the checkpoint window) and discarded preemptive LLM streams. The log holds every
-- call from before 0017 and a sample since, so older days are complete and later ones partial (timed_calls says how
-- many).
UPDATE "ai_usage_daily" d SET
  "timed_calls" = x."timed",
  "duration_ms_sum" = x."sum_ms",
  "duration_ms_max" = x."max_ms",
  "latency_hist" = x."hist"
FROM (
  SELECT
    ("at" AT TIME ZONE 'Asia/Kuala_Lumpur')::date AS "day", "user_id", "flow", "step", "model", "unit",
    count(*) AS "timed", sum("duration_ms") AS "sum_ms", max("duration_ms") AS "max_ms",
    ARRAY[
    count(*) FILTER (WHERE "duration_ms" <= 100),
    count(*) FILTER (WHERE "duration_ms" > 100 AND "duration_ms" <= 200),
    count(*) FILTER (WHERE "duration_ms" > 200 AND "duration_ms" <= 300),
    count(*) FILTER (WHERE "duration_ms" > 300 AND "duration_ms" <= 500),
    count(*) FILTER (WHERE "duration_ms" > 500 AND "duration_ms" <= 750),
    count(*) FILTER (WHERE "duration_ms" > 750 AND "duration_ms" <= 1000),
    count(*) FILTER (WHERE "duration_ms" > 1000 AND "duration_ms" <= 1500),
    count(*) FILTER (WHERE "duration_ms" > 1500 AND "duration_ms" <= 2000),
    count(*) FILTER (WHERE "duration_ms" > 2000 AND "duration_ms" <= 3000),
    count(*) FILTER (WHERE "duration_ms" > 3000 AND "duration_ms" <= 5000),
    count(*) FILTER (WHERE "duration_ms" > 5000 AND "duration_ms" <= 10000),
    count(*) FILTER (WHERE "duration_ms" > 10000)
  ]::bigint[] AS "hist"
  FROM "ai_usage_log"
  WHERE "duration_ms" IS NOT NULL
    AND NOT ("step" IN ('asr', 'tts') AND "unit" IN ('seconds', 'chars'))
    AND "step" <> 'llm.preemptive'
  GROUP BY 1, "user_id", "flow", "step", "model", "unit"
) x
WHERE d."day" = x."day" AND d."user_id" IS NOT DISTINCT FROM x."user_id" AND d."flow" = x."flow" AND d."step" = x."step"
  AND d."model" = x."model" AND d."unit" = x."unit";--> statement-breakpoint
-- Web captures (POST /api/capture) as ingestion requests and their stages, from captures.timings. A web capture's
-- timings carry transcribe / decide / extract / total; the voice agent's carry jev / waited and are skipped (its turns
-- are timed from the turn log from now on). The user is the workspace's owner when the tenant has exactly one user (a
-- shared tenant's captures stay without one). `total` measured runCapture only (the route now also counts the upload);
-- a capture that ended early has no total and counts as an untimed sample. Errors: captures that saved nothing.
INSERT INTO "latency_daily" ("day", "user_id", "scope", "name", "samples", "errors", "timed", "duration_ms_sum", "duration_ms_max", "latency_hist", "updated_at")
SELECT
  s."day", s."user_id", s."scope", s."name",
  count(*), count(*) FILTER (WHERE s."failed"), count(s."ms"), coalesce(sum(s."ms"), 0), coalesce(max(s."ms"), 0),
  ARRAY[
    count(*) FILTER (WHERE s."ms" <= 100 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 100 AND s."ms" <= 200 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 200 AND s."ms" <= 300 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 300 AND s."ms" <= 500 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 500 AND s."ms" <= 750 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 750 AND s."ms" <= 1000 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 1000 AND s."ms" <= 1500 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 1500 AND s."ms" <= 2000 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 2000 AND s."ms" <= 3000 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 3000 AND s."ms" <= 5000 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 5000 AND s."ms" <= 10000 AND s."ms" IS NOT NULL),
    count(*) FILTER (WHERE s."ms" > 10000 AND s."ms" IS NOT NULL)
  ]::bigint[],
  max(s."at")
FROM (
  SELECT
    (c."created_at" AT TIME ZONE 'Asia/Kuala_Lumpur')::date AS "day",
    (SELECT CASE WHEN count(*) = 1 THEN min(u."id") END FROM "auth_users" u WHERE u."tenant_id" = c."tenant_id") AS "user_id",
    v."scope", v."name", v."ms", c."status" = 'failed' AS "failed", c."created_at" AS "at"
  FROM "captures" c
  CROSS JOIN LATERAL (VALUES
    ('request', CASE WHEN c."kind" = 'voice' THEN 'ingest.web_voice' ELSE 'ingest.web_text' END, (c."timings" ->> 'total')::numeric),
    ('step', 'capture.transcribe', (c."timings" ->> 'transcribe')::numeric),
    ('step', 'capture.decide', (c."timings" ->> 'decide')::numeric),
    ('step', 'capture.extract', (c."timings" ->> 'extract')::numeric)
  ) AS v("scope", "name", "ms")
  WHERE (c."timings" ? 'total' OR c."timings" ? 'decide' OR c."timings" ? 'transcribe')
    AND (v."scope" = 'request' OR v."ms" IS NOT NULL)
) s
GROUP BY s."day", s."user_id", s."scope", s."name";
