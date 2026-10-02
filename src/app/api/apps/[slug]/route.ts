import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { updateAppAppearance } from "@/lib/apps";
import { APP_COLORS, type AppColor } from "@/lib/db/schema";
import { currentTenantId } from "@/lib/db/tenant";

/**
 * PATCH { color?: AppColor | null, themed?: boolean }
 * `color` picks the app's colour template; `themed: false` keeps the app's own pages on the default background.
 */
export async function PATCH(req: Request, ctx: RouteContext<"/api/apps/[slug]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const body = (await req.json()) as { color?: string | null; themed?: unknown };
  const patch: { color?: AppColor | null; themed?: boolean } = {};
  if ("color" in body) {
    if (body.color != null && !APP_COLORS.includes(body.color as AppColor)) return NextResponse.json({ error: "Unknown colour" }, { status: 400 });
    patch.color = (body.color ?? null) as AppColor | null;
  }
  if ("themed" in body) {
    if (typeof body.themed !== "boolean") return NextResponse.json({ error: "themed must be true or false" }, { status: 400 });
    patch.themed = body.themed;
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  const tenantId = await currentTenantId();
  const [row] = await updateAppAppearance(tenantId, slug, patch);
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
