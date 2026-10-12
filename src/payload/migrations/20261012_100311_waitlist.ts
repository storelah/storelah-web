import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "payload"."waitlist" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"email" varchar NOT NULL,
  	"source" varchar,
  	"joined_at" timestamp(3) with time zone NOT NULL,
  	"confirmation_sent_at" timestamp(3) with time zone,
  	"confirmation_error" varchar,
  	"user_agent" varchar,
  	"ip_hash" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD COLUMN "waitlist_id" integer;
  CREATE UNIQUE INDEX "waitlist_email_idx" ON "payload"."waitlist" USING btree ("email");
  CREATE INDEX "waitlist_joined_at_idx" ON "payload"."waitlist" USING btree ("joined_at");
  CREATE INDEX "waitlist_updated_at_idx" ON "payload"."waitlist" USING btree ("updated_at");
  CREATE INDEX "waitlist_created_at_idx" ON "payload"."waitlist" USING btree ("created_at");
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_waitlist_fk" FOREIGN KEY ("waitlist_id") REFERENCES "payload"."waitlist"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_waitlist_id_idx" ON "payload"."payload_locked_documents_rels" USING btree ("waitlist_id");`)

  // Move the rows of the old public.waitlist (drizzle/0022) here, then drop it. Drizzle's 0027 handed that table to
  // payload_cms so this migration may read and drop it; it runs before this one in pnpm release. Nobody who joined
  // before this release got a confirmation email, so confirmation_sent_at stays empty for them.
  await db.execute(sql`
  DO $$
  BEGIN
    IF to_regclass('public.waitlist') IS NOT NULL THEN
      INSERT INTO "payload"."waitlist" ("email", "source", "joined_at", "user_agent", "ip_hash", "created_at", "updated_at")
      SELECT lower(trim("email")), "source", "created_at", "user_agent", "ip_hash", "created_at", now()
      FROM public."waitlist"
      ORDER BY "created_at"
      ON CONFLICT ("email") DO NOTHING;
      DROP TABLE public."waitlist";
    END IF;
  END
  $$;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  // Drops the list. The old public.waitlist is not recreated: re-run drizzle/0022 by hand if you ever need it back.
  await db.execute(sql`
   ALTER TABLE "payload"."waitlist" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "payload"."waitlist" CASCADE;
  ALTER TABLE "payload"."payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_waitlist_fk";
  
  DROP INDEX "payload"."payload_locked_documents_rels_waitlist_id_idx";
  ALTER TABLE "payload"."payload_locked_documents_rels" DROP COLUMN "waitlist_id";`)
}
