import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { saveView } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

/** POST { title, config } -> { id }. Adds a designed view (a "custom" component) to the app's Overview. */
export async function POST(req: Request, ctx: RouteContext<"/api/apps/[slug]/views">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const body = (await req.json()) as { title?: unknown; config?: unknown };
  const tenantId = await currentTenantId();
  const saved = await saveView(tenantId, slug, typeof body.title === "string" ? body.title : "", body.config);
  if (!saved.ok) return NextResponse.json({ error: saved.errors.join("; ") }, { status: 400 });
  return NextResponse.json({ id: saved.id });
}
