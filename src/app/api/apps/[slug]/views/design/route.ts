import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { enabledBuildModels } from "@/lib/ai/build-models";
import { getAppBundle } from "@/lib/apps";
import { designCodeView } from "@/lib/ai/design-code-view";
import { designView } from "@/lib/ai/design-view";
import { currentTenantId } from "@/lib/db/tenant";
import { withUsageRequest } from "@/lib/usage/context";
import { timeRequest } from "@/lib/usage/queue";

// A bespoke view is two model calls, the second writing a whole file (with up to two fix-up rounds).
export const maxDuration = 300;

/**
 * POST { request, mode? } -> a designed view to preview. Nothing is saved.
 * mode "blocks" (default): composed from the fixed vocabulary ({ kind: "blocks", title, config, preview, collection }).
 * mode "code": a bespoke React file run in a sandbox ({ kind: "code", title, config, js, brief, ... }).
 */
export async function POST(req: Request, ctx: RouteContext<"/api/apps/[slug]/views/design">) {
  const denied = await guardApi();
  if (denied) return denied;
  // Loads the admin's builder toggles, so this request's default model (generateModel / codeModel) follows them.
  await enabledBuildModels();
  const { slug } = await ctx.params;
  const { request, mode } = (await req.json()) as { request?: string; mode?: string };
  if (!request || request.trim().length < 4) return NextResponse.json({ error: "Describe the view you want." }, { status: 400 });
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) return NextResponse.json({ error: "App not found" }, { status: 404 });
  try {
    const view = await withUsageRequest({ flow: "design_view", userId, tenantId }, () =>
      mode === "code"
        ? timeRequest("build.view.code", () => designCodeView(tenantId, bundle, request.trim()))
        : timeRequest("build.view.blocks", () => designView(tenantId, bundle, request.trim())),
    );
    return NextResponse.json(view);
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
