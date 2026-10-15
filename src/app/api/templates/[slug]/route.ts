import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { templatesChanged } from "@/lib/templates/cache";
import { badRequest, notFound, SLUG } from "@/lib/templates/http";
import { checkTemplateSpec } from "@/lib/templates/spec";
import { deleteTemplate, getTemplate } from "@/lib/templates/templates";

/**
 * GET -> { template: TemplateDetail, warnings: string[] } (with its spec): a published template, or one of the caller's
 * own. `warnings` are the build rules its spec does not follow (it still works), as the export reports them.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/templates/[slug]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  if (!SLUG.test(slug)) return badRequest("Bad template slug");
  const template = await getTemplate(slug, await currentTenantId());
  if (!template) return notFound();
  const body = { template, warnings: checkTemplateSpec(template.spec).warnings };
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
