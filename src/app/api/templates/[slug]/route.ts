import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { catalogueOf, templatesChanged, tooNewFor } from "@/lib/templates/cache";
import { badRequest, notFound, SLUG } from "@/lib/templates/http";
import { checkTemplateSpec } from "@/lib/templates/spec";
import { deleteTemplate, getTemplate, templateAppOf } from "@/lib/templates/templates";

/**
 * GET -> { template: TemplateDetail, warnings: string[], yours } (with its spec): a published template, or one of the
 * caller's own. `warnings` are the build rules its spec does not follow (it still works), as the export reports them.
 * `yours`: the caller's app set up from it ({ slug, name }), else null: the phone offers to open it instead.
 * A build that knows less of the block catalogue than it needs (`x-catalogue`) gets 404, as the gallery doesn't list it.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/templates/[slug]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  if (!SLUG.test(slug)) return badRequest("Bad template slug");
  const tenantId = await currentTenantId();
  const template = await getTemplate(slug, tenantId);
  if (!template || tooNewFor(template.spec, catalogueOf(req.headers))) return notFound();
  const body = { template, warnings: checkTemplateSpec(template.spec).warnings, yours: await templateAppOf(tenantId, slug, template.spec) };
  return NextResponse.json(body satisfies ResponseOf<"template">, { headers: { "cache-control": "no-store" } });
}

/** DELETE -> { ok: true }. Only the caller's own templates; apps already made from it stay. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/templates/[slug]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  if (!SLUG.test(slug)) return badRequest("Bad template slug");
  if (!(await deleteTemplate(await currentTenantId(), slug))) return notFound();
  templatesChanged();
  return NextResponse.json({ ok: true });
}
