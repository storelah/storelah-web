/**
 * A `blocks` card's data on the server (docs/architecture/template-foundation.md section 3, "The data route"): the
 * shared plan (@storelah/shared/blocks/data) run on Postgres. Engine values come from the request's money memo, so
 * every card of one request reads the app's money facts once, from one REPEATABLE READ snapshot: two cards never
 * disagree, and a payday the scheduled job commits halfway through can't count twice.
 */
import { finishBlocks, PageNotFound, planBlocks, type PlanOptions } from "@storelah/shared/blocks/data";
import { parseKey } from "@storelah/shared/blocks/pages";
import type { MoneyFacts } from "@storelah/shared/money/values";
import type { BlocksData } from "@storelah/shared/records/component-data";
import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";
import { engineOf, loadMoney } from "@/lib/money/store";
import { blockReads } from "@/lib/records";
import type { LoadCtx } from "@/components/renderer/views/view";

/** The app's money facts, read at most once per request. */
export type MoneyMemo = () => Promise<MoneyFacts | null>;

/** A request's money memo for an app: null facts for an app with no engine, without a read. */
export function moneyMemo(tenantId: string, app: { slug: string; config: unknown }, today: string): MoneyMemo {
  let facts: Promise<MoneyFacts | null> | undefined;
  return () => (facts ??= engineOf(app.config) ? loadMoney(tenantId, app.slug, today) : Promise.resolve(null));
}

/** What the data route asked of a card: one page (`?page=`), or Home's current page only (`?surface=home`). */
export type BlocksAsk = { page?: string | null; surface?: "home" };

/** A page key the card can't page to: the route answers 404. */
export class BadPage extends Error {}

export async function loadBlocks(ctx: LoadCtx<BlocksConfig>): Promise<BlocksData> {
  const { config, today, tenantId } = ctx;
  const facts = config.values ? ((await ctx.money?.()) ?? null) : null;
  const opts: PlanOptions = { today, facts, surface: ctx.blocks?.surface };
  const raw = ctx.blocks?.page;
  if (raw != null && raw !== "") {
    const key = config.pages ? parseKey(config.pages.by, raw) : null;
    if (key === null) throw new BadPage(`No page ${raw}`);
    opts.page = key;
  }
  let plan;
  try {
    plan = planBlocks(config, opts);
  } catch (e) {
    if (opts.page !== undefined && e instanceof PageNotFound) throw new BadPage(e.message);
    throw e;
  }
  const tables = new Map<string, Parameters<typeof blockReads>[2] extends ReadonlyMap<string, infer C> ? C : never>([[ctx.col.key, ctx.col]]);
  const filters = [...ctx.filters];
  for (const job of plan.jobs) {
    if (tables.has(job.table)) continue;
    const other = ctx.related(job.table);
    if (!other) throw new Error(`Unknown table ${job.table}`);
    tables.set(job.table, other.col);
    filters.push(...other.filters);
  }
  return finishBlocks(plan, await blockReads(tenantId, plan.jobs, tables, filters));
}
