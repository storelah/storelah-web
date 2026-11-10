import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { failureCode } from "@/lib/ingest/capture-log";
import { homeNow } from "@/lib/notify/now";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET -> { day, entries, cards }. Home's apps page (docs/architecture/notifications.md): what every app's notification
 * rules hold now, overdue first, and each app's card (src/lib/notify/now.ts). Worked out afresh on each read, so a
 * to-do ticked anywhere is gone from it on the next one.
 */
export async function GET() {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  try {
    return NextResponse.json(await homeNow(tenantId), { headers: NO_STORE });
  } catch (e) {
    // Never the raw error: a database error carries the SQL and the caller's tenant id.
    console.error(`[home/now] could not work out Home's list: ${failureCode(e)}`);
    return NextResponse.json({ error: "Could not load what's due. Try again." }, { status: 500, headers: NO_STORE });
  }
}
