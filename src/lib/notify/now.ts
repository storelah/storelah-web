/**
 * The notification rules on the server (docs/architecture/notifications.md): each app's `notify` (frozen into
 * `apps.config` at adoption) worked out at a moment by the shared evaluator (@storelah/shared/notify/evaluate), over the
 * reads it plans, run on Postgres by blockReads, and the money engine's facts for an app that runs it. Home's route
 * (GET /api/home/now) and the scheduled job (./tick.ts) both go through `appsNow`, so they never disagree.
 */
import { APP_TZ, wallTime } from "@storelah/shared/clock";
import type { HomeNowResponse } from "@storelah/shared/api/contracts";
import { evaluateApp, noticeRules, notifyReads, orderEntries, type AppNow, type NotifyMoment, type NotifyTable } from "@storelah/shared/notify/evaluate";
import type { HomeCardConfig, NotifyConfig } from "@storelah/shared/notify/rules";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { listApps, listCollections } from "@/lib/apps";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { failureCode } from "@/lib/ingest/capture-log";
import { serverToday } from "@/lib/money/clock";
import { engineOf, loadMoney } from "@/lib/money/store";
import { blockReads } from "@/lib/records";

/** Now on the app's clock: the server's day (MONEY_TODAY pins it locally) and the wall time, "HH:MM". */
export function notifyMoment(at: Date = new Date()): NotifyMoment {
  const w = wallTime(at, APP_TZ);
  return { date: serverToday(), time: `${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(2, "0")}` };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** An app's rules, as its config keeps them; null when it has none. Its spec was checked when it was adopted. */
export function notifyOf(config: unknown): NotifyConfig | null {
  const notify = isObject(config) ? config.notify : undefined;
  return isObject(notify) && Array.isArray(notify.rules) && notify.rules.length > 0 ? (notify as NotifyConfig) : null;
}

/** An app's card on Home's apps page, as its config keeps it; null when it has none. */
export function cardConfigOf(config: unknown): HomeCardConfig | null {
  const layout = isObject(config) ? config.layout : undefined;
  const home = isObject(layout) ? layout.home : undefined;
  const card = isObject(home) ? home.card : undefined;
  return isObject(card) && typeof card.figure === "string" && Array.isArray(card.pill) ? (card as HomeCardConfig) : null;
}

type App = Awaited<ReturnType<typeof listApps>>[number];
export type AppNowResult = { app: App; notify: NotifyConfig | null; now: AppNow };

/**
 * The day each of the tenant's stored rule notices was written, by app and dedupe key, over the last two months: a pay
 * month's threshold shows on Home on that day only.
 */
async function storedDays(tenantId: string, appIds: string[]): Promise<Map<string, Record<string, string>>> {
  if (!appIds.length) return new Map();
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({ appId: t.notices.appId, key: t.notices.dedupeKey, day: sql<string>`to_char(${t.notices.createdAt} at time zone ${APP_TZ}, 'YYYY-MM-DD')` })
      .from(t.notices)
      .where(and(eq(t.notices.tenantId, tenantId), inArray(t.notices.appId, appIds), eq(t.notices.kind, "threshold"), gt(t.notices.createdAt, sql`now() - interval '62 days'`))),
  );
  const out = new Map<string, Record<string, string>>();
  for (const r of rows) if (r.key) out.set(r.appId, { ...out.get(r.appId), [r.key]: r.day });
  return out;
}

/**
 * Every app of the tenant at a moment, in Home's order (newest first, as GET /api/apps): what its rules hold, the
 * notices they'd store and its card. `only: "notices"` (the scheduled job) works out just the rules that store a notice,
 * skips apps with none, and leaves cards out. An app whose reads fail holds nothing and its card only its name (never
 * figures it didn't read), and is said in the log.
 */
export async function appsNow(tenantId: string, at: NotifyMoment, opts: { only?: "notices" } = {}): Promise<AppNowResult[]> {
  const forJob = opts.only === "notices";
  const [apps, cols] = await Promise.all([listApps(tenantId), listCollections(tenantId)]);
  const wanted = apps
    .map((app) => ({ app, notify: forJob ? noticeRules(notifyOf(app.config)) : notifyOf(app.config), card: forJob ? null : cardConfigOf(app.config) }))
    .filter((a) => !forJob || a.notify);
  const stored = forJob ? new Map<string, Record<string, string>>() : await storedDays(tenantId, wanted.filter((a) => a.notify).map((a) => a.app.id));
  return Promise.all(
    wanted.map(async ({ app, notify, card }): Promise<AppNowResult> => {
      // Nothing due and no card figures: an app with neither rules nor a card, or one whose reads failed.
      const empty: AppNowResult = { app, notify, now: evaluateApp({ appId: app.id, notify: null, card: null, at, tables: {}, reads: {} }) };
      if (!notify && !card) return empty;
      try {
        const own = cols.filter((c) => c.appId === app.id);
        const jobs = notifyReads(notify, at);
        const byKey = new Map(own.map((c) => [c.key, c]));
        const reads = jobs.length ? await blockReads(tenantId, jobs, byKey) : {};
        const tables: Record<string, NotifyTable> = Object.fromEntries(own.map((c) => [c.key, { label: c.label, fields: c.fields.map((f) => ({ key: f.key, type: f.type, options: f.options as NotifyTable["fields"][number]["options"] })) }]));
        const rows = Object.fromEntries(Object.entries(reads).flatMap(([id, r]) => (r.kind === "rows" ? [[id, { rows: r.rows, count: r.count }]] : [])));
        const money = engineOf(app.config) ? await loadMoney(tenantId, app.slug, at.date) : null;
        return { app, notify, now: evaluateApp({ appId: app.id, notify, card, at, tables, reads: rows, money, stored: stored.get(app.id) }) };
      } catch (e) {
        console.warn(`[notify] app ${app.id} could not be worked out: ${failureCode(e)}`);
        return empty;
      }
    }),
  );
}

/**
 * The body of GET /api/home/now: every app's lines in one list, overdue first, oldest first, then by day and time; and
 * each app's card, in Home's order.
 */
export async function homeNow(tenantId: string, at: NotifyMoment = notifyMoment()): Promise<HomeNowResponse> {
  const results = await appsNow(tenantId, at);
  const byId = new Map(results.map((r) => [r.app.id, r]));
  const entries = orderEntries(results.flatMap((r) => r.now.entries)).map((e) => {
    const { app, notify } = byId.get(e.appId)!;
    return {
      id: e.id,
      appSlug: app.slug,
      appName: app.name,
      emoji: notify?.emoji ?? "",
      rule: e.rule,
      kind: e.kind,
      when: e.when,
      late: e.late,
      subject: e.subject,
      detail: e.detail,
      recordId: e.recordId,
      doneField: e.doneField,
    };
  });
  const cards = results.map(({ app, now }) => ({
    appSlug: app.slug,
    appName: app.name,
    templateSlug: app.templateSlug,
    figure: now.card?.figure ?? null,
    caption: now.card?.caption ?? null,
    pill: now.card?.pill ?? null,
  }));
  return { day: at.date, entries, cards };
}
