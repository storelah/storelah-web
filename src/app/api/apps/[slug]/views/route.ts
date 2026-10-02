import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { saveView, VIEW_TYPES, type ViewType } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

/** POST { title, config, type? } -> { id }. Adds a designed view ("custom" blocks, or "code") to the app's Overview. */
export async function POST(req: Request, ctx: RouteContext<"/api/apps/[slug]/views">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const body = (await req.json()) as { title?: unknown; config?: unknown; type?: unknown };
  const type = (VIEW_TYPES as readonly unknown[]).includes(body.type ?? "custom") ? ((body.type ?? "custom") as ViewType) : null;
  if (!type) return NextResponse.json({ error: `Unknown view type ${String(body.type)}` }, { status: 400 });
  const tenantId = await currentTenantId();
  const saved = await saveView(tenantId, slug, typeof body.title === "string" ? body.title : "", body.config, type);
  if (!saved.ok) return NextResponse.json({ error: saved.errors.join("; ") }, { status: 400 });
  return NextResponse.json({ id: saved.id });
}
