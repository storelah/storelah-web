import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { LAYOUT_FIXED_EXPORT_REASON } from "@/lib/templates/spec";
import { exportAppSpec } from "@/lib/templates/templates";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET -> {spec, warnings, skipped}: the app as a template spec (the Build page's "new app" card); 404 {missing}; 400 when
 * the app's layout is its template's.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/apps/[slug]/spec">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const tenantId = await currentTenantId();
  const out = await exportAppSpec(tenantId, slug);
  if (!out) return NextResponse.json({ error: "Not found", missing: true }, { status: 404, headers: NO_STORE });
  if (out.fixed) return NextResponse.json({ error: LAYOUT_FIXED_EXPORT_REASON }, { status: 400, headers: NO_STORE });
  // `errors` stays server-side: the wire body is the spec plus what the import would warn about or skip.
  return NextResponse.json({ spec: out.spec, warnings: out.warnings, skipped: out.skipped } satisfies ResponseOf<"appSpec">, {
    headers: NO_STORE,
  });
}
