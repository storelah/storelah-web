import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { enabledBuildModels } from "@/lib/ai/build-models";
import { getAppBundle } from "@/lib/apps";
import { designView } from "@/lib/ai/design-view";
import { MAX_PROMPT_CHARS, MIN_DESIGN_REQUEST_CHARS, PROMPT_TOO_LONG } from "@/lib/ai/prompt-limits";
import { currentTenantId } from "@/lib/db/tenant";
import { rateLimit } from "@/lib/rate-limit";
import { withUsageRequest } from "@/lib/usage/context";
import { timeRequest } from "@/lib/usage/queue";
import { jsonObject } from "@/lib/route-checks";
import { isLayoutFixed, LAYOUT_FIXED_REASON } from "@/lib/templates/spec";

export const maxDuration = 300;

/**
 * POST { request } (MIN_DESIGN_REQUEST_CHARS to MAX_PROMPT_CHARS characters) -> a view composed from the fixed vocabulary, to preview
 * ({ kind: "blocks", title, config, preview, collection }). Nothing is saved. 429 past the per-user limits. 400 when the
 * app's layout is its template's.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/apps/[slug]/views/design">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  const body = ((await jsonObject(req)) ?? {}) as { request?: unknown };
  const request = typeof body.request === "string" ? body.request.trim() : "";
  if (request.length < MIN_DESIGN_REQUEST_CHARS) return NextResponse.json({ error: "Describe the view you want." }, { status: 400 });
  if (request.length > MAX_PROMPT_CHARS) return NextResponse.json({ error: PROMPT_TOO_LONG }, { status: 400 });
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) return NextResponse.json({ error: "App not found" }, { status: 404 });
  if (isLayoutFixed(bundle.app.config)) return NextResponse.json({ error: LAYOUT_FIXED_REASON }, { status: 400 });
  const limited = await rateLimit("design", userId);
  if (limited) return limited;
  // Loads the admin's builder toggles, so this request's default model (generateModel) follows them.
  await enabledBuildModels();
  try {
    const view = await withUsageRequest({ flow: "design_view", userId, tenantId }, () => timeRequest("build.view.blocks", () => designView(tenantId, bundle, request)));
    return NextResponse.json(view);
  } catch (e) {
    console.error("[views/design] design failed", e);
    return NextResponse.json({ error: "Could not design that view. Try again." }, { status: 500 });
  }
}
