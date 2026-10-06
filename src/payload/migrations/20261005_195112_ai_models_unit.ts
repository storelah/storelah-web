import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "payload"."enum_ai_models_unit" AS ENUM('tokens', 'seconds', 'chars');
  ALTER TABLE "payload"."ai_models" ADD COLUMN "unit" "payload"."enum_ai_models_unit" DEFAULT 'tokens' NOT NULL;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload"."ai_models" DROP COLUMN "unit";
  DROP TYPE "payload"."enum_ai_models_unit";`)
}
