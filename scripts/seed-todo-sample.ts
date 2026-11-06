/**
 * Lim's To-do, as the approved prototype draws it (docs/design/expenses-template/poc.html TD_SEED): the published
 * template adopted as "Use this template" makes it, then his Work and Personal to-dos, each on its day around the
 * server's today (src/lib/money/clock.ts) and added when the prototype says. Run it with `MONEY_TODAY=2026-11-15` to
 * stand on the prototype's Sunday.
 *
 *   MONEY_TODAY=2026-11-15 pnpm tsx --tsconfig tsconfig.json scripts/seed-todo-sample.ts [email]
 *
 * With an email, into that user's workspace; without one, into the demo tenant. A local database only
 * (scripts/local-only.ts). Run twice, it finds the To-do it made and changes nothing: one To-do per account.
 */
import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { pool, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { serverToday } from "@/lib/money/clock";
import { adoptTemplate, templateAppOf } from "@/lib/templates/templates";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";
import { limSample } from "@storelah/shared/templates/todo-sample";
import type { Ymd } from "@storelah/shared/money/ymd";
import { assertLocalSeedTarget } from "./local-only";
import { tenantFor } from "./seed-expenses-sample";
import { seedTemplates } from "./templates-seed";

const SLUG = "todo";

/** Adopts To-do in a tenant and fills its lists around `today`. Returns the app's slug, and whether it was already there. */
export async function seedTodoSample(tenantId: string, today: Ymd = serverToday()): Promise<{ slug: string; existed: boolean }> {
  const had = await templateAppOf(tenantId, SLUG, TO_DO_SPEC);
  if (had) return { slug: had.slug, existed: true };

  await seedTemplates({ log: false });
  const made = await adoptTemplate(tenantId, SLUG);
  if (!made.ok) throw new Error(`Adopting To-do was refused: ${made.errors.join(" ")}`);

  const sample = limSample(today);
  await withTenant(tenantId, async (tx) => {
    const [app] = await tx.select({ id: t.apps.id }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, made.value.slug))).limit(1);
    const cols = await tx.select({ id: t.collections.id, key: t.collections.key }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, app.id)));
    for (const [key, { rows, added }] of Object.entries(sample)) {
      const collectionId = cols.find((c) => c.key === key)!.id;
      // One at a time, so the entry numbers follow the prototype's order; each added when it says.
      for (const [i, data] of rows.entries()) await tx.insert(t.records).values({ tenantId, collectionId, data, source: "form", createdAt: new Date(added[i]) });
    }
  });
  return { slug: made.value.slug, existed: false };
}

async function main() {
  assertLocalSeedTarget("seed-todo-sample");
  const today = serverToday();
  const tenantId = await tenantFor(process.argv[2]);
  const { slug, existed } = await seedTodoSample(tenantId, today);
  console.log(existed ? `seed-todo-sample: ${slug} is already there.` : `seed-todo-sample: made ${slug}, around ${today}.`);
}

if (process.argv[1]?.endsWith("seed-todo-sample.ts")) {
  main()
    .catch((e) => {
      console.error(`seed-todo-sample: ${(e as Error).message}`);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
