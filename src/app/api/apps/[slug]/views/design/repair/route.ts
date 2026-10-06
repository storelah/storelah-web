import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { enabledBuildModels } from "@/lib/ai/build-models";
import { getAppBundle } from "@/lib/apps";
import { repairCodeView, type CodeRepairInput } from "@/lib/ai/design-code-view";
import { currentTenantId } from "@/lib/db/tenant";
import { withUsageRequest } from "@/lib/usage/context";
import { timeRequest } from "@/lib/usage/queue";
import { CodeV1 } from "@/lib/registry/code";
import { validateAgainst } from "@/lib/registry/validate";

export const maxDuration = 300;

/** POST { request, title, brief, config, preview, error } -> { config, js }: a coded view that threw in the preview, fixed once. Nothing is saved. */
export async function POST(req: Request, ctx: RouteContext<"/api/apps/[slug]/views/design/repair">) {
  const denied = await guardApi();
  if (denied) return denied;
  // Loads the admin's builder toggles, so this request's default model (generateModel / codeModel) follows them.
  await enabledBuildModels();
  const { slug } = await ctx.params;
  const body = (await req.json()) as Partial<CodeRepairInput>;
  const config = validateAgainst<CodeRepairInput["config"]>(CodeV1, body.config);
  if (!config.ok) return NextResponse.json({ error: config.errors.join("; ") }, { status: 400 });
  if (typeof body.error !== "string" || !body.error) return NextResponse.json({ error: "Missing the error to fix." }, { status: 400 });
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) return NextResponse.json({ error: "App not found" }, { status: 404 });
  try {
    const fixed = await withUsageRequest({ flow: "design_view", userId, tenantId }, () => timeRequest("build.view.repair", () => repairCodeView(bundle, {
      request: String(body.request ?? ""),
      title: String(body.title ?? ""),
      brief: String(body.brief ?? ""),
      config: config.value,
      preview: body.preview && typeof body.preview === "object" ? body.preview : {},
      error: body.error as string,
    })));
    return NextResponse.json(fixed);
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
