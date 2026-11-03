import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { failureCode } from "@/lib/ingest/capture-log";
import { notificationsPage } from "@/lib/notifications-page";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET ?cursor=<opaque> -> { rows, nextCursor, now, unsaved? }. Notifications: the capture log and the money engine's
 * lines in one list, newest first (src/lib/notifications-page.ts). A cursor that doesn't decode starts from the top.
 * GET /api/captures stays for older builds.
 */
export async function GET(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  try {
    return NextResponse.json(await notificationsPage(tenantId, { cursor: new URL(req.url).searchParams.get("cursor") }), { headers: NO_STORE });
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[notifications] could not load the list: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not load your notifications. Try again." }, { status: 500, headers: NO_STORE });
  }
}
