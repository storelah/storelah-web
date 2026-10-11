import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { enabledBuildModels } from "@/lib/ai/build-models";
import { getAppBundle } from "@/lib/apps";
import { designView } from "@/lib/ai/design-view";
import { currentTenantId } from "@/lib/db/tenant";
import { withUsageRequest } from "@/lib/usage/context";
import { timeRequest } from "@/lib/usage/queue";

export const maxDuration = 300;

/** POST { request } -> a view composed from the fixed vocabulary, to preview ({ kind: "blocks", title, config, preview, collection }). Nothing is saved. */
export async function POST(req: Request, ctx: RouteContext<"/api/apps/[slug]/views/design">) {
  const denied = await guardApi();
  if (denied) return denied;
  // Loads the admin's builder toggles, so this request's default model (generateModel) follows them.
  await enabledBuildModels();
  const { slug } = await ctx.params;
  const { request } = (await req.json()) as { request?: string };
  if (!request || request.trim().length < 4) return NextResponse.json({ error: "Describe the view you want." }, { status: 400 });
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) return NextResponse.json({ error: "App not found" }, { status: 404 });
  try {
    const view = await withUsageRequest({ flow: "design_view", userId, tenantId }, () =>
      timeRequest("build.view.blocks", () => designView(tenantId, bundle, request.trim())),
    );
    return NextResponse.json(view);
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
