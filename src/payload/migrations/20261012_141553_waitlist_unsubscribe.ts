import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload"."waitlist" ADD COLUMN "unsubscribed_at" timestamp(3) with time zone;
  CREATE INDEX "waitlist_unsubscribed_at_idx" ON "payload"."waitlist" USING btree ("unsubscribed_at");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "payload"."waitlist_unsubscribed_at_idx";
  ALTER TABLE "payload"."waitlist" DROP COLUMN "unsubscribed_at";`)
}
