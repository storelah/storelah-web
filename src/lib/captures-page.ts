/**
 * The body of GET /api/captures (src/app/api/captures/route.ts), without the request: a page of the capture log
 * (apps.ts captureLog), the server's clock, and `unsaved` (apps.ts unsavedCount, the Expo app's red dot on
 * Notifications) on the first page of the whole log only. A later page (a cursor) or one app's log leaves it out, so
 * paging and an app's own list never pay for the count. Tested against the database in agent/tests/capture-extract.test.ts.
 */
import { captureLog, unsavedCount } from "@/lib/apps";

export async function capturesPage(tenantId: string, opts: { cursor?: string | null; appId?: string }) {
  const first = !opts.cursor && !opts.appId;
  const [page, unsaved] = await Promise.all([captureLog(tenantId, { cursor: opts.cursor, appId: opts.appId }), first ? unsavedCount(tenantId) : undefined]);
  return { ...page, now: new Date().toISOString(), ...(unsaved === undefined ? {} : { unsaved }) };
}
