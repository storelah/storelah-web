import { NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { badRequest, failure, SLUG } from "@/lib/templates/http";
import { createDraft, exportAppSpec, isTemplateCategory, listMine, listPublished } from "@/lib/templates/templates";
import { TEMPLATE_CATEGORIES, TEMPLATE_GOOD_FOR_MAX as GOOD_FOR_MAX } from "@/lib/db/schema";

/**
 * GET -> { templates: TemplateSummary[], mine: TemplateSummary[] }
 * `templates`: every published one, Storelah's defaults first, then the community's, newest first.
 * `mine`: the caller's own, drafts included, newest first.
 */
export async function GET() {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  const [templates, mine] = await Promise.all([listPublished(tenantId), listMine(tenantId)]);
  return NextResponse.json({ templates, mine });
}

/**
 * POST { appSlug, name?, description?, goodFor?, category? } -> 201 { template: TemplateDetail, warnings: string[], skipped: string[] }
 * Exports one of the caller's apps (structure only, never entries) as a draft template under their name. `warnings`
 * are build rules the app does not follow (it still works); `skipped` are components that could not be exported.
 * 400 { error, errors } when the app would not make a working template; 404 when there is no such app.
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { appSlug?: unknown; name?: unknown; description?: unknown; goodFor?: unknown; category?: unknown } | null;
  if (!body || typeof body.appSlug !== "string" || !SLUG.test(body.appSlug)) return badRequest("appSlug: the slug of one of your apps");
  if (body.name !== undefined && (typeof body.name !== "string" || body.name.trim().length < 1 || body.name.length > 60)) return badRequest("name: 1 to 60 characters");
  if (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 300)) return badRequest("description: up to 300 characters");
  if (body.goodFor !== undefined && (typeof body.goodFor !== "string" || body.goodFor.length > GOOD_FOR_MAX)) return badRequest(`goodFor: up to ${GOOD_FOR_MAX} characters`);
  if (body.category !== undefined && !isTemplateCategory(body.category)) return badRequest(`category: one of ${TEMPLATE_CATEGORIES.join(", ")}`);
  const [access, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const exported = await exportAppSpec(tenantId, body.appSlug);
  if (!exported) return NextResponse.json({ error: "App not found" }, { status: 404 });
  if (exported.errors.length) return failure({ ok: false, status: 400, errors: exported.errors });
  const draft = await createDraft(tenantId, exported.spec, {
    name: body.name as string | undefined,
    description: body.description as string | undefined,
    goodFor: body.goodFor as string | undefined,
    category: body.category,
    authorName: access.name,
  });
  if (!draft.ok) return failure(draft);
  const { warnings, ...template } = draft.value;
  return NextResponse.json({ template, warnings, skipped: exported.skipped }, { status: 201 });
}
