import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { getAppBundle } from "@/lib/apps";
import { designView } from "@/lib/ai/design-view";
import { currentTenantId } from "@/lib/db/tenant";

export const maxDuration = 120;

/** POST { request } -> a designed view to preview ({ title, config, preview, collection }). Nothing is saved. */
export async function POST(req: Request, ctx: RouteContext<"/api/apps/[slug]/views/design">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const { request } = (await req.json()) as { request?: string };
  if (!request || request.trim().length < 4) return NextResponse.json({ error: "Describe the view you want." }, { status: 400 });
  const tenantId = await currentTenantId();
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) return NextResponse.json({ error: "App not found" }, { status: 404 });
  try {
    return NextResponse.json(await designView(tenantId, bundle, request.trim()));
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
