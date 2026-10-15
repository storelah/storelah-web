import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { captureLog } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET ?cursor=<opaque>&app=<appId> -> { rows, nextCursor, now }. The next page of the log, optionally for one app. `now`
 * is the server's clock, so a client can show "2 min ago" without trusting its own.
 */
export async function GET(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  const q = new URL(req.url).searchParams;
  try {
    const page = await captureLog(tenantId, { cursor: q.get("cursor"), appId: q.get("app") || undefined });
    return NextResponse.json({ ...page, now: new Date().toISOString() }, { headers: NO_STORE });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400, headers: NO_STORE });
  }
}
