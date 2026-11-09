/**
 * The notification rules' scheduled job (docs/architecture/notifications.md, "Where it runs"): it stores the lines the
 * rules say to keep in Notifications, as `notices` rows, beside the payday job (src/lib/money/tick.ts) in the same web
 * service, with its own switch, NOTIFY_TICK_DISABLED. NOTIFY_TICK_FIRST_MS [15000] after boot, then every
 * NOTIFY_TICK_MS [300000], on unref'd timers.
 *
 * A run does nothing in quiet hours (22:00 to 08:00 on the app's clock): it reads nothing and writes nothing. Otherwise
 * it finds every tenant with an app whose rules store a notice (owner connection, as the payday job's scan), and for
 * each one:
 *
 *  1. works out those rules at this moment (./now.ts appsNow, `only: "notices"`): the notices they would store;
 *  2. in one transaction as actor `app`, tries the tenant's lock (busy: another run has it, so leave it to the next),
 *     reads what was stored today and which of the drafts' keys exist, and keeps only what planNotices allows: never a
 *     key twice, at most PER_APP_A_DAY from one app and PER_ACCOUNT_A_DAY in all, counted on the app's clock;
 *  3. writes them with their dedupe keys, the unique (app_id, dedupe_key) the backstop if two runs race;
 *  4. once committed, hands each written row to the push hook (./push.ts), which sends nothing yet.
 */
import { APP_TZ } from "@storelah/shared/clock";
import { isQuiet, planNotices, storedKey, type StoredToday } from "@storelah/shared/notify/calm";
import type { NotifyMoment } from "@storelah/shared/notify/evaluate";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { failureCode } from "@/lib/ingest/capture-log";
import { envNum } from "@/lib/ingest/config";
import { appsNow, notifyMoment } from "./now";
import { noPush, type PushHook, type StoredNotice } from "./push";

/** The kinds the rules store, which the caps count. */
const RULE_KINDS = ["reminder", "threshold"] as const;

const lockKey = (tenantId: string) => sql`hashtextextended(${`notify:${tenantId}`}, 0)`;

/** The tenants with an app whose config carries rules. `tenantId` narrows it to one, for tests. */
export async function notifyTenants(opts: { tenantId?: string } = {}): Promise<string[]> {
  const rows = await db
    .selectDistinct({ tenantId: t.apps.tenantId })
    .from(t.apps)
    .where(and(sql`jsonb_typeof(${t.apps.config} -> 'notify' -> 'rules') = 'array'`, opts.tenantId ? eq(t.apps.tenantId, opts.tenantId) : undefined));
  return rows.map((r) => r.tenantId);
}

/** What the tenant has stored today, on the app's clock, and which of `keys` it already holds. */
async function storedToday(tx: Tx, tenantId: string, keys: { appId: string; dedupeKey: string }[]): Promise<StoredToday> {
  const today = sql`(${t.notices.createdAt} at time zone ${APP_TZ})::date = (now() at time zone ${APP_TZ})::date`;
  const counts = await tx
    .select({ appId: t.notices.appId, n: sql<number>`count(*)::int` })
    .from(t.notices)
    .where(and(eq(t.notices.tenantId, tenantId), inArray(t.notices.kind, [...RULE_KINDS]), today))
    .groupBy(t.notices.appId);
  const held = keys.length
    ? await tx
        .select({ appId: t.notices.appId, key: t.notices.dedupeKey })
        .from(t.notices)
        .where(and(eq(t.notices.tenantId, tenantId), inArray(t.notices.dedupeKey, [...new Set(keys.map((k) => k.dedupeKey))])))
    : [];
  return {
    keys: new Set(held.map((h) => storedKey(h.appId, h.key ?? ""))),
    byApp: Object.fromEntries(counts.map((c) => [c.appId, c.n])),
    account: counts.reduce((sum, c) => sum + c.n, 0),
  };
}

/**
 * One tenant's run: the notices its rules allow now, written once. Returns what it wrote, or "busy" when another run
 * holds the tenant.
 */
export async function notifyTenant(tenantId: string, at: NotifyMoment, push: PushHook = noPush): Promise<StoredNotice[] | "busy"> {
  const drafts = (await appsNow(tenantId, at, { only: "notices" })).flatMap((r) => r.now.notices);
  if (!drafts.length) return [];
  const written = await withTenant(
    tenantId,
    async (tx) => {
      const { rows } = await tx.execute<{ got: boolean }>(sql`select pg_try_advisory_xact_lock(${lockKey(tenantId)}) as got`);
      if (rows[0]?.got !== true) return "busy" as const;
      const keep = planNotices(drafts, at, await storedToday(tx, tenantId, drafts));
      if (!keep.length) return [];
      const inserted = await tx
        .insert(t.notices)
        .values(keep.map((d) => ({ tenantId, appId: d.appId, kind: d.kind, payload: { rule: d.rule, text: d.text }, actor: "app", dedupeKey: d.dedupeKey })))
        .onConflictDoNothing()
        .returning({ id: t.notices.id, appId: t.notices.appId, kind: t.notices.kind, payload: t.notices.payload });
      return inserted.map((r): StoredNotice => ({ id: r.id, tenantId, appId: r.appId, kind: r.kind, text: String(r.payload.text ?? "") }));
    },
    { actor: "app" },
  );
  if (written === "busy") return written;
  for (const notice of written) {
    try {
      await push(notice);
    } catch (e) {
      console.warn(`[notify] push of ${notice.id} failed: ${failureCode(e)}`);
    }
  }
  return written;
}

/** One run over every tenant with rules. Returns how many notices it wrote; none in quiet hours. */
export async function runNotifyTick(at: NotifyMoment = notifyMoment(), opts: { tenantId?: string; push?: PushHook } = {}): Promise<number> {
  if (isQuiet(at.time)) return 0;
  let written = 0;
  for (const tenantId of await notifyTenants(opts)) {
    try {
      const done = await notifyTenant(tenantId, at, opts.push);
      if (done !== "busy") written += done.length;
    } catch (e) {
      console.warn(`[notify] tenant ${tenantId} failed: ${failureCode(e)}`);
    }
  }
  return written;
}

type Global = { notifyTick?: ReturnType<typeof setInterval> };
const g = globalThis as unknown as Global;

/** Starts the job. Idempotent, and the timers are unref'd so they never keep a process alive. */
export function startNotifyTick() {
  if (g.notifyTick) return;
  const every = envNum("NOTIFY_TICK_MS", 300_000, 1);
  const first = envNum("NOTIFY_TICK_FIRST_MS", 15_000, 1);
  let running = false;
  const tick = () => {
    // A run that outlasts the interval isn't joined by the next one in this process.
    if (running) return;
    running = true;
    runNotifyTick()
      .then((n) => n > 0 && console.info(`[notify] stored ${n} notice(s)`))
      .catch((e: unknown) => console.warn(`[notify] run failed: ${failureCode(e)}`))
      .finally(() => {
        running = false;
      });
  };
  setTimeout(tick, first).unref?.();
  g.notifyTick = setInterval(tick, every);
  g.notifyTick.unref?.();
}
