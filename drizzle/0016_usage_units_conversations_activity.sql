CREATE TABLE "user_activity_daily" (
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"active_seconds" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_activity_daily_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
CREATE TABLE "voice_conversations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text,
	"tenant_id" uuid,
	"room" text,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"turns" integer DEFAULT 0 NOT NULL,
	"asr_seconds_sent" numeric(12, 3) DEFAULT 0 NOT NULL,
	"asr_seconds_heard" numeric(12, 3) DEFAULT 0 NOT NULL,
	"tts_chars" integer DEFAULT 0 NOT NULL,
	"tts_cached_chars" integer DEFAULT 0 NOT NULL,
	"tts_audio_ms" integer DEFAULT 0 NOT NULL,
	"tts_provider" text DEFAULT '' NOT NULL,
	"llm_input_tokens" integer DEFAULT 0 NOT NULL,
	"llm_output_tokens" integer DEFAULT 0 NOT NULL,
	"jev_input_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(16, 8) DEFAULT 0 NOT NULL,
	"breakdown" jsonb DEFAULT '{"asr":0,"tts":0,"llm":0,"jev":0,"other":0}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_usage_log" ADD COLUMN "unit" text DEFAULT 'tokens' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage_log" ADD COLUMN "quantity" numeric(16, 4) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_activity_daily" ADD CONSTRAINT "user_activity_daily_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_conversations" ADD CONSTRAINT "voice_conversations_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_activity_daily_day" ON "user_activity_daily" USING btree ("day");--> statement-breakpoint
CREATE INDEX "voice_conversations_user_started" ON "voice_conversations" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "voice_conversations_started" ON "voice_conversations" USING btree ("started_at");--> statement-breakpoint
-- Same access as ai_usage_log: the default privileges of 0001 already hand app_user the new tables when the migrating
-- login created them; granted explicitly so a database migrated by another login matches. payload_cms gets nothing
-- (0013): the admin's own views read these through the read-only owner pool (src/lib/db/read.ts), never as Payload.
GRANT SELECT, INSERT, UPDATE, DELETE ON "voice_conversations", "user_activity_daily" TO "app_user";--> statement-breakpoint
REVOKE ALL ON "voice_conversations", "user_activity_daily" FROM payload_cms;
