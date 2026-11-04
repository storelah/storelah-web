import { NextResponse } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { jsonObject } from "@/lib/route-checks";
import { templatesChanged } from "@/lib/templates/cache";
import { badRequest, SLUG } from "@/lib/templates/http";
import { setupTemplate } from "@/lib/templates/setup";

/**
 * POST { answers, clientKey } -> 201 { slug, name }: a new app from a template with setup, made from the answers in one
 * transaction (src/lib/templates/setup.ts). The same clientKey again -> 200 with the app it made. 400 { error, step }
 * when an answer or a check refuses, in words, with the step to go back to; 404 if the template is not visible; 409
 * when a table is full, or { error, slug } when the caller already set this template up (the app to open instead).
 */
export async function POST(req: Request, ctx: RouteContext<"/api/templates/[slug]/setup">) {
  const denied = await guardApi();
  if (denied) return denied;
  const { slug } = await ctx.params;
  if (!SLUG.test(slug)) return badRequest("Bad template slug");
  const body = ((await jsonObject(req)) ?? {}) as { answers?: unknown; clientKey?: unknown };
  const result = await setupTemplate(await currentTenantId(), slug, body);
  if (!result.ok) return NextResponse.json({ error: result.error, ...(result.step ? { step: result.step } : {}), ...(result.slug ? { slug: result.slug } : {}) }, { status: result.status });
  // The adoption count on the gallery cards went up.
  if (!result.replayed) templatesChanged();
  return NextResponse.json({ slug: result.slug, name: result.name } satisfies ResponseOf<"templateSetup">, { status: result.replayed ? 200 : 201 });
}
