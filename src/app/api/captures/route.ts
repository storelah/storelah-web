import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { captureLog } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

/** GET ?cursor=<opaque>&app=<appId> -> { rows, nextCursor }. The next page of the log, optionally for one app. */
export async function GET(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  const q = new URL(req.url).searchParams;
  try {
    return NextResponse.json(await captureLog(tenantId, { cursor: q.get("cursor"), appId: q.get("app") || undefined }));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
