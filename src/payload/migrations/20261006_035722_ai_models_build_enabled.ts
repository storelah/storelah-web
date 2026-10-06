import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * "Show in app builder" (buildEnabled). Off by default; the builder models already in the catalogue are switched on,
 * so the picker offers what it offered before this column existed. The ids are BUILD_MODELS (src/lib/ai/models.ts)
 * as of this migration, written out so the migration does not change if that list does.
 */
const BUILDER_MODELS_NOW = [
  'qwen3.8-max',
  'qwen3.7-max',
  'qwen3.8-flash',
  'qwen3.8-27b',
  'qwen3-coder-plus',
  'qwen3-coder-480b-a35b-instruct',
  'qwen3-coder-next',
  'qwen3-coder-flash',
  'glm-5.3',
  'glm-5.2',
  'deepseek-v4-pro',
  'deepseek-v4.1-flash',
  'kimi-k3',
  'kimi-k2.7-code',
]

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload"."ai_models" ADD COLUMN "build_enabled" boolean DEFAULT false;`)
  await db.execute(sql`
   UPDATE "payload"."ai_models" SET "build_enabled" = true WHERE "model_id" IN (${sql.join(
     BUILDER_MODELS_NOW.map((id) => sql`${id}`),
     sql`, `,
   )});`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload"."ai_models" DROP COLUMN "build_enabled";`)
}
