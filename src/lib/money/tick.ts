/**
 * The scheduled job that posts each payday's row (docs/architecture/template-foundation.md section 6). It runs inside
 * the web service, from src/instrumentation.ts: 5 s after boot, then every 60 s, on unref'd timers. MONEY_TICK_DISABLED
 * turns it off.
 *
 * A run scans every tenant on the owner connection for sources due by today in APP_TZ, 100 apps a read, reading again
 * until none are left, and works through each app one payday at a time, oldest first, each in its own transaction as
 * actor `app`:
 *
 *  1. try the app's lock (a command takes the same one, waiting). Busy means leave the app to the next run;
 *  2. read the facts again, so a command that landed between two paydays is seen;
 *  3. post exactly one row with its posting, its notice and the cursor moved on (postDue), unless the result fails the
 *     audit: then the source is held for an hour with one notice, so nothing builds on a wrong number;
 *  4. commit, and start again until caught up.
 *
 * A full table rolls the payday back and holds the source for an hour, with one notice. Any other error backs off
 * through `attempts` and `retry_at`. The cursor and the partial unique on (source_id, natural) mean a payday is never
 * posted twice.
 */
import { audit } from "@storelah/shared/money/audit";
import { applyEffects, postDue } from "@storelah/shared/money/commands";
import type { Ymd } from "@storelah/shared/money/ymd";
import { serverToday } from "./clock";
import { and, asc, eq, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { db, withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { failureCode } from "@/lib/ingest/capture-log";
import { envNum } from "@/lib/ingest/config";
import { limitErrorMessage, TABLE_FULL_MESSAGE } from "@/lib/record-limits";
import { findMoneyApp, readFacts, tryLockMoney, writeEffects, type MoneyApp } from "./store";

/** Why the job stopped posting a source for now. */
export type HeldReason = "table_full" | "audit_failed";

/** How long a held source waits before the job tries it again. */
const HOLD_MS = 60 * 60 * 1000;
/** The most paydays one app catches up in one run, so a run always ends. */
const MAX_PAYDAYS = 500;

const retryOk = or(isNull(t.repeatSources.retryAt), lte(t.repeatSources.retryAt, sql`now()`));

/**
 * The apps with a source due by `today`, the longest waiting first, leaving out `skip` (the apps a run has already been
 * through). `tenantId` narrows it to one tenant's, for tests.
 */
export async function dueApps(
  today: Ymd,
  opts: { tenantId?: string; limit?: number; skip?: readonly string[] } = {},
): Promise<{ tenantId: string; appId: string }[]> {
  return db
    .select({ tenantId: t.repeatSources.tenantId, appId: t.repeatSources.appId })
    .from(t.repeatSources)
    .where(
      and(
        lte(t.repeatSources.nextDue, today),
        retryOk,
        opts.tenantId ? eq(t.repeatSources.tenantId, opts.tenantId) : undefined,
        opts.skip?.length ? notInArray(t.repeatSources.appId, [...opts.skip]) : undefined,
      ),
    )
    .groupBy(t.repeatSources.tenantId, t.repeatSources.appId)
    .orderBy(sql`min(${t.repeatSources.nextDue})`)
    .limit(opts.limit ?? 100);
}

type Step = "posted" | "moved" | "held" | "failed" | "busy" | "done";
type Picked = { id: string; name: string; natural: string | null; attempts: number };

/** Holds a source for an hour and posts one notice about it, once per payday and reason. */
async function hold(tx: Tx, app: MoneyApp, source: Picked, reason: HeldReason) {
  const { tenantId, appId } = app;
  await tx
    .update(t.repeatSources)
    .set({ heldReason: reason, retryAt: new Date(Date.now() + HOLD_MS) })
    .where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.id, source.id)));
  const [table] = await tx.select({ label: t.collections.label }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, app.tables.moneyIn))).limit(1);
  await tx
    .insert(t.notices)
    .values({
      tenantId,
      appId,
      kind: "source_held",
      payload: { what: source.name, reason, ...(reason === "table_full" ? { table: table?.label ?? null } : {}) },
      actor: "app",
      dedupeKey: `${reason}:${source.id}:${source.natural}`,
    })
    .onConflictDoNothing();
}

/** One payday of one app, in its own transaction. */
async function postOne(tenantId: string, appId: string, today: Ymd): Promise<Step> {
  // The source this payday is for, once it is known, so a failure can hold or back off that one.
  const ctx: { picked?: Picked & { app: MoneyApp } } = {};
  try {
    return await withTenant(
      tenantId,
      async (tx): Promise<Step> => {
        if (!(await tryLockMoney(tx, appId))) return "busy";
        const app = await findMoneyApp(tx, tenantId, appId, "id");
        if (!app) return "done";
        const [source] = await tx
          .select({ id: t.repeatSources.id, name: t.repeatSources.name, natural: t.repeatSources.nextNatural, attempts: t.repeatSources.attempts })
          .from(t.repeatSources)
          .where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.appId, appId), lte(t.repeatSources.nextDue, today), retryOk))
          .orderBy(asc(t.repeatSources.nextDue), asc(t.repeatSources.createdAt), asc(t.repeatSources.id))
          .limit(1);
        if (!source) return "done";
        ctx.picked = { ...source, app };
        const facts = await readFacts(tx, app, today);
        const effects = postDue(facts, source.id);
        if (!effects) {
          // The cursor says nothing is due after all: the stored date was stale.
          await tx.update(t.repeatSources).set({ nextDue: null }).where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.id, source.id)));
          return "moved";
        }
        const problems = audit(applyEffects(facts, effects));
        if (problems.length) {
          console.warn(`money tick: held ${source.id} of app ${appId}: ${problems.join(" ")}`);
          await hold(tx, app, source, "audit_failed");
          return "held";
        }
        const ids = await writeEffects(tx, app, effects, "app");
        await tx
          .update(t.repeatSources)
          .set({ heldReason: null, retryAt: null, attempts: 0 })
          .where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.id, source.id)));
        const recordId = ids.get("payday");
        if (recordId) await tx.insert(t.notices).values({ tenantId, appId, kind: "row_added", recordId, actor: "app" });
        return "posted";
      },
      { actor: "app" },
    );
  } catch (e) {
    const at = ctx.picked;
    if (!at) throw e;
    if (limitErrorMessage(e) === TABLE_FULL_MESSAGE) {
      await withTenant(tenantId, (tx) => hold(tx, at.app, at, "table_full"), { actor: "app" });
      return "held";
    }
    // Anything else: try again later, waiting longer each time, up to the hold's hour.
    const wait = Math.min(HOLD_MS, 60_000 * 2 ** at.attempts);
    console.warn(`money tick: payday of ${at.id} failed (attempt ${at.attempts + 1}): ${failureCode(e)}`);
    await withTenant(
      tenantId,
      (tx) =>
        tx
          .update(t.repeatSources)
          .set({ attempts: at.attempts + 1, retryAt: new Date(Date.now() + wait) })
          .where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.id, at.id))),
      { actor: "app" },
    );
    return "failed";
  }
}

/**
 * Catches one app up, a payday at a time. `between` runs after each committed payday, so a test can land a command
 * between two. Returns how many paydays it went through, and whether another run held the app.
 */
export async function tickApp(
  tenantId: string,
  appId: string,
  { today = serverToday(), between }: { today?: Ymd; between?: () => Promise<void> } = {},
): Promise<{ posted: number; busy: boolean }> {
  let posted = 0;
  for (let i = 0; i < MAX_PAYDAYS; i++) {
    const step = await postOne(tenantId, appId, today);
    if (step === "busy") return { posted, busy: true };
    if (step === "done") break;
    if (step === "posted") posted += 1;
    if (between) await between();
  }
  return { posted, busy: false };
}

/**
 * One run over every app with something due, `batch` apps a read, reading again until none are left that this run
 * hasn't been through: an app it left busy, held or failed waits for the next run. Returns how many paydays it went
 * through.
 */
export async function runMoneyTick(today: Ymd = serverToday(), opts: { tenantId?: string; batch?: number } = {}): Promise<number> {
  let posted = 0;
  const done: string[] = [];
  for (;;) {
    const due = await dueApps(today, { tenantId: opts.tenantId, limit: opts.batch ?? 100, skip: done });
    if (due.length === 0) break;
    for (const { tenantId, appId } of due) {
      done.push(appId);
      try {
        posted += (await tickApp(tenantId, appId, { today })).posted;
      } catch (e) {
        console.warn(`money tick: app ${appId} failed: ${failureCode(e)}`);
      }
    }
  }
  return posted;
}

type Global = { moneyTick?: ReturnType<typeof setInterval> };
const g = globalThis as unknown as Global;

/**
 * Starts the job: MONEY_TICK_FIRST_MS [5000] after boot, then every MONEY_TICK_MS [60000]. Idempotent, and the timers
 * are unref'd so they never keep a process alive.
 */
export function startMoneyTick() {
  if (g.moneyTick) return;
  const every = envNum("MONEY_TICK_MS", 60_000, 1);
  const first = envNum("MONEY_TICK_FIRST_MS", 5_000, 1);
  let running = false;
  const tick = () => {
    // A run that outlasts the interval isn't joined by the next one in this process.
    if (running) return;
    running = true;
    runMoneyTick()
      .then((n) => n > 0 && console.info(`money tick: posted ${n} payday(s)`))
      .catch((e: unknown) => console.warn(`money tick: run failed: ${failureCode(e)}`))
      .finally(() => {
        running = false;
      });
  };
  setTimeout(tick, first).unref?.();
  g.moneyTick = setInterval(tick, every);
  g.moneyTick.unref?.();
}
