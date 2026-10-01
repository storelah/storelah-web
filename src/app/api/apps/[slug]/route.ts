import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { setAppColor } from "@/lib/apps";
import { APP_COLORS, type AppColor } from "@/lib/db/schema";
import { currentTenantId } from "@/lib/db/tenant";

/** PATCH { color: AppColor | null } */
export async function PATCH(req: Request, ctx: RouteContext<"/api/apps/[slug]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const { color } = (await req.json()) as { color?: string | null };
  if (color != null && !APP_COLORS.includes(color as AppColor)) return NextResponse.json({ error: "Unknown colour" }, { status: 400 });
  const tenantId = await currentTenantId();
  const [row] = await setAppColor(tenantId, slug, (color ?? null) as AppColor | null);
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
