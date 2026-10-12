import { NextResponse } from "next/server";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { templatesChanged } from "@/lib/templates/cache";
import { badRequest, failure, SLUG } from "@/lib/templates/http";
import { publish } from "@/lib/templates/templates";

/** POST -> { template: TemplateSummary }. Lists one of the caller's templates for everyone, under their name. 400 when its spec no longer checks out; 404 if not theirs. */
export async function POST(_req: Request, ctx: RouteContext<"/api/templates/[slug]/publish">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  if (!SLUG.test(slug)) return badRequest("Bad template slug");
  const result = await publish(await currentTenantId(), slug);
  if (result.ok) templatesChanged();
  return result.ok ? NextResponse.json({ template: result.value }) : failure(result);
}
