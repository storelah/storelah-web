import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { templatesChanged } from "@/lib/templates/cache";
import { badRequest, notFound, SLUG } from "@/lib/templates/http";
import { deleteTemplate, getTemplate } from "@/lib/templates/templates";

/** GET -> { template: TemplateDetail } (with its spec): a published template, or one of the caller's own. */
export async function GET(_req: Request, ctx: RouteContext<"/api/templates/[slug]">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  if (!SLUG.test(slug)) return badRequest("Bad template slug");
  const template = await getTemplate(slug, await currentTenantId());
  return template ? NextResponse.json({ template }) : notFound();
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
