import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { appsResponse } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

/** GET -> {apps: (App & {collections})[]}: the tenant's apps, newest first, with their tables and columns. */
export async function GET() {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  const body = await appsResponse(tenantId);
  return NextResponse.json(body satisfies ResponseOf<"apps">, { headers: { "cache-control": "no-store" } });
}
