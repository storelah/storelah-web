/**
 * The body of GET /api/notifications (src/app/api/notifications/route.ts): the capture log (apps.ts captureLogRows) and
 * the lines in `notices` (the money engine's, and the notification rules', src/lib/notify/tick.ts) in one list, newest
 * first, by keyset on (shown_at, id). A capture, a Claude or held line and a rule's line show when they happened. A
 * row's or a top-up's line shows at the live row's date, through `record_id`, so a moved row's line follows the move,
 * and its amount and name are the row's own. A line whose row has gone is left out.
 * `unsaved` comes on the first page, as GET /api/captures sends it. /api/captures stays as it is for older builds.
 */
import { APP_TZ } from "@storelah/shared/clock";
import { noticeText } from "@storelah/shared/logs/notification";
import type { NoticeRow } from "@storelah/shared/api/contracts";
import { and, desc, eq, sql } from "drizzle-orm";
import { captureLogRows, decodeLogCursor, encodeLogCursor, unsavedCount, utcText, type CaptureLogRow, type LogCursor } from "@/lib/apps";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { MONEY_COLUMNS } from "@/lib/money/store";

const ROW_KINDS = sql.raw(`('row_added', 'top_up_added')`);
const shownAt = sql`case when ${t.notices.kind} in ${ROW_KINDS} then ${t.records.occurredAt} else ${t.notices.createdAt} end`;

/** One row of the list, before it is sent: NotificationsPage in the shared contracts once it is JSON. */
export type NotificationRow = ({ type: "capture" } & CaptureLogRow) | NoticeRow;
export type NotificationsBody = { rows: NotificationRow[]; nextCursor: string | null; now: string; unsaved?: number };

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Up to `limit` of the money engine's lines after `after`, newest first, each with its time in `ats`. */
async function noticeRows(tenantId: string, after: LogCursor | null, limit: number): Promise<{ rows: NoticeRow[]; ats: string[] }> {
  const m = MONEY_COLUMNS.moneyIn;
  const found = await withTenant(tenantId, (tx) =>
    tx
      .select({
        id: t.notices.id,
        kind: t.notices.kind,
        payload: t.notices.payload,
        appId: t.notices.appId,
        appName: t.apps.name,
        appSlug: t.apps.slug,
        appIcon: t.apps.icon,
        appIconColor: t.apps.iconColor,
        // The app's currency, which its rows' lines are written in (absent: ringgit)
        currency: sql<string | null>`${t.apps.engineState} ->> 'currency'`,
        recordId: t.notices.recordId,
        data: t.records.data,
        day: sql<string | null>`to_char(${t.records.occurredAt} at time zone ${APP_TZ}, 'YYYY-MM-DD')`,
        at: utcText(shownAt),
      })
      .from(t.notices)
      .innerJoin(t.apps, and(eq(t.apps.id, t.notices.appId), eq(t.apps.tenantId, tenantId)))
      .leftJoin(t.records, and(eq(t.records.id, t.notices.recordId), eq(t.records.tenantId, tenantId)))
      .where(
        and(
          eq(t.notices.tenantId, tenantId),
          sql`(${t.notices.kind} not in ${ROW_KINDS} or ${t.records.id} is not null)`,
          after ? sql`(${shownAt}, ${t.notices.id}) < (${after.at}::timestamptz, ${after.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(shownAt), desc(t.notices.id))
      .limit(limit),
  );
  const rows = found.map((r): NoticeRow => {
    const payload = (r.payload ?? {}) as Record<string, unknown>;
    const fromRow = r.data !== null;
    const value = fromRow ? r.data![m.amount] : null;
    const subject = {
      kind: r.kind,
      what: fromRow ? text(r.data![m.what]) : text(payload.what),
      amount: typeof value === "number" && Number.isFinite(value) ? Math.round(value * 100) : null,
      reason: text(payload.reason),
      table: text(payload.table),
      // A notification rule's line, as its template worded it when it was stored.
      text: text(payload.text),
      currency: r.currency,
    };
    return {
      type: "notice",
      id: r.id,
      kind: r.kind,
      appId: r.appId,
      appName: r.appName,
      appSlug: r.appSlug,
      appIcon: r.appIcon,
      appIconColor: r.appIconColor,
      recordId: r.recordId,
      what: subject.what,
      amount: subject.amount,
      reason: subject.reason,
      date: fromRow ? r.day : null,
      shownAt: new Date(r.at).toISOString(),
      text: noticeText(subject),
    };
  });
  return { rows, ats: found.map((r) => r.at) };
}

export async function notificationsPage(tenantId: string, opts: { cursor?: string | null; limit?: number } = {}): Promise<NotificationsBody> {
  const limit = Math.min(opts.limit ?? 50, 100);
  const after = decodeLogCursor(opts.cursor);
  const [captures, notices, unsaved] = await Promise.all([
    captureLogRows(tenantId, { after, limit: limit + 1 }),
    noticeRows(tenantId, after, limit + 1),
    after ? undefined : unsavedCount(tenantId),
  ]);
  const merged: { at: string; id: string; row: NotificationRow }[] = [
    ...captures.rows.map((row, i) => ({ at: captures.ats[i], id: row.id, row: { type: "capture" as const, ...row } })),
    ...notices.rows.map((row, i) => ({ at: notices.ats[i], id: row.id, row })),
  ];
  // Newest first, as Postgres orders (shown_at, id): the times are fixed-width UTC text, and ids break a tie.
  merged.sort((a, b) => (a.at !== b.at ? (a.at < b.at ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  const page = merged.slice(0, limit);
  const last = page[page.length - 1];
  return {
    rows: page.map((p) => p.row),
    nextCursor: merged.length > limit && last ? encodeLogCursor({ at: last.at, id: last.id }) : null,
    now: new Date().toISOString(),
    ...(unsaved === undefined ? {} : { unsaved }),
  };
}
