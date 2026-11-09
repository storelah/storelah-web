import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { catalogueOf, templatesChanged } from "@/lib/templates/cache";
import { badRequest, failure, SLUG } from "@/lib/templates/http";
import { adoptTemplate, setupNeededReason } from "@/lib/templates/templates";

/**
 * POST -> 201 { slug, name }: a new app in the caller's account built from the template's structure (no entries),
 * at /apps/<slug>. Slug and name get a number when the caller already has them. 404 if the template is not visible. 400
 * on a template with setup, worded for the phone or the web by `x-client`: only its setup route builds one. 409
 * { error, slug } when the caller already has an app from it: one To-do per account, the app to open instead. A build that
 * knows less of the block catalogue than it needs (`x-catalogue`) gets 404, as the gallery doesn't list it to that build.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/templates/[slug]/adopt">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  if (!SLUG.test(slug)) return badRequest("Bad template slug");
  const result = await adoptTemplate(await currentTenantId(), slug, setupNeededReason(req.headers), catalogueOf(req.headers));
  // The adoption count on the gallery cards went up.
  if (result.ok) templatesChanged();
  return result.ok ? NextResponse.json(result.value, { status: 201 }) : failure(result);
}
