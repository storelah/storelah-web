import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { appBundleResponse, deleteApp, getAppBundle, updateAppAppearance } from "@/lib/apps";
import { APP_COLORS, type AppColor } from "@/lib/db/schema";
import { currentTenantId } from "@/lib/db/tenant";
import { isAppIconKey, isIconColorKey } from "@/lib/app-icons";
import { jsonObject } from "@/lib/route-checks";

/**
 * GET -> {app, collections, components, theme: {name, chart, tokens}, views, today}: what the app page draws from; 404
 * when the app is not this tenant's.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/apps/[slug]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const tenantId = await currentTenantId();
  const body = await appBundleResponse(tenantId, slug);
  if (!body) return NextResponse.json({ error: "Not found" }, { status: 404, headers: { "cache-control": "no-store" } });
  return NextResponse.json(body satisfies ResponseOf<"app">, { headers: { "cache-control": "no-store" } });
}

/**
 * PATCH { color?: AppColor | null, themed?: boolean, name?: string, icon?: AppIconKey, iconColor?: IconColorKey }
 * `color` picks the app's colour template; `themed: false` keeps the app's own pages on the default background.
 * `name`, `icon` and `iconColor` are how the app appears on the home-screen grid (src/lib/app-icons.ts).
 */
export async function PATCH(req: Request, ctx: RouteContext<"/api/apps/[slug]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const body = (await jsonObject(req)) as { color?: string | null; themed?: unknown; name?: unknown; icon?: unknown; iconColor?: unknown } | null;
  if (!body) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  const patch: { color?: AppColor | null; themed?: boolean; name?: string; icon?: string; iconColor?: string } = {};
  if ("name" in body) {
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (name.length < 1 || name.length > 30) return NextResponse.json({ error: "A name of 1 to 30 characters" }, { status: 400 });
    patch.name = name;
  }
  if ("icon" in body) {
    if (!isAppIconKey(body.icon)) return NextResponse.json({ error: "Unknown icon" }, { status: 400 });
    patch.icon = body.icon;
  }
  if ("iconColor" in body) {
    if (!isIconColorKey(body.iconColor)) return NextResponse.json({ error: "Unknown icon colour" }, { status: 400 });
    patch.iconColor = body.iconColor;
  }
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

/**
 * DELETE { name } -> removes the app and everything in it. `name` must equal the app's name exactly:
 * the UI asks the person to type it, and the server checks it too so a stray request cannot delete.
 */
export async function DELETE(req: Request, ctx: RouteContext<"/api/apps/[slug]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const { name } = ((await jsonObject(req)) ?? {}) as { name?: string };
  const tenantId = await currentTenantId();
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (typeof name !== "string" || name.trim() !== bundle.app.name) return NextResponse.json({ error: "Type the app's name exactly to delete it." }, { status: 400 });
  await deleteApp(tenantId, slug);
  return NextResponse.json({ ok: true });
}
