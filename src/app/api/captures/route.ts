import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { captureLog } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { isUuid } from "@/lib/route-checks";
import { failureCode } from "@/lib/ingest/capture-log";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET ?cursor=<opaque>&app=<appId> -> { rows, nextCursor, now }. The next page of the log, optionally for one app. `now`
 * is the server's clock, so a client can show "2 min ago" without trusting its own. An `app` that is not an id is a 404;
 * a cursor that does not decode starts from the top (captureLog).
 */
export async function GET(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  const q = new URL(req.url).searchParams;
  const appId = q.get("app") || undefined;
  if (appId !== undefined && !isUuid(appId)) return NextResponse.json({ error: "App not found" }, { status: 404, headers: NO_STORE });
  try {
    const page = await captureLog(tenantId, { cursor: q.get("cursor"), appId });
    return NextResponse.json({ ...page, now: new Date().toISOString() }, { headers: NO_STORE });
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[captures] could not load the log: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not load your entries. Try again." }, { status: 500, headers: NO_STORE });
  }
}
