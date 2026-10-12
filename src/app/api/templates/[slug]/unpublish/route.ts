import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { templatesChanged } from "@/lib/templates/cache";
import { badRequest, failure, SLUG } from "@/lib/templates/http";
import { unpublish } from "@/lib/templates/templates";

/** POST -> { template: TemplateSummary }. Takes one of the caller's templates back to draft (no longer listed for others). 404 if not theirs. */
export async function POST(_req: Request, ctx: RouteContext<"/api/templates/[slug]/unpublish">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  if (!SLUG.test(slug)) return badRequest("Bad template slug");
  const result = await unpublish(await currentTenantId(), slug);
  if (result.ok) templatesChanged();
  return result.ok ? NextResponse.json({ template: result.value }) : failure(result);
}
