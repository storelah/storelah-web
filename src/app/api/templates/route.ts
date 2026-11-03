import { NextResponse, type NextRequest } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { cachedPublished, catalogueOf, markMine, tooNew } from "@/lib/templates/cache";
import { badRequest, failure, SLUG } from "@/lib/templates/http";
import { createDraft, exportAppSpec, isTemplateCategory, listMine, listMineDetails, listPublished } from "@/lib/templates/templates";
import { TEMPLATE_CATEGORIES, TEMPLATE_GOOD_FOR_MAX as GOOD_FOR_MAX } from "@/lib/db/schema";
import { jsonObject } from "@/lib/route-checks";
import { LAYOUT_FIXED_EXPORT_REASON } from "@/lib/templates/spec";

/**
 * GET [?detail=1] -> { templates: TemplateSummary[], mine: TemplateSummary[] }
 * `templates`: every published one, Storelah's defaults first, then the community's, newest first.
 * `mine`: the caller's own, drafts included, newest first.
 * `?detail=1` gives each with its spec (TemplateDetail), for a client that draws the templates itself (the Expo app).
 * The detail list comes from the gallery's shared cache (cachedPublished, refreshed by templatesChanged()), with the
 * caller's own marked `isMine`; `mine` is read per request.
 * A build that knows less of the block catalogue than a template needs (`x-catalogue`, catalogueOf) isn't sent it,
 * after the shared cache; the web sends no catalogue and sees every template.
 */
export async function GET(req: NextRequest) {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  const detail = req.nextUrl.searchParams.get("detail") === "1";
  const catalogue = catalogueOf(req.headers);
  if (detail) {
    const [published, mine] = await Promise.all([cachedPublished(), listMineDetails(tenantId)]);
    const hidden = tooNew(published, catalogue);
    const body = { templates: markMine(published, mine).filter((t) => !hidden.has(t.slug)), mine } satisfies ResponseOf<"templates">;
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  }
  const [templates, mine, published] = await Promise.all([listPublished(tenantId), listMine(tenantId), Number.isFinite(catalogue) ? cachedPublished() : Promise.resolve([])]);
  const hidden = tooNew(published, catalogue);
  return NextResponse.json({ templates: templates.filter((t) => !hidden.has(t.slug)), mine } satisfies ResponseOf<"templates">, { headers: { "cache-control": "no-store" } });
}

/**
 * POST { appSlug, name?, description?, goodFor?, category? } -> 201 { template: TemplateDetail, warnings: string[], skipped: string[] }
 * Exports one of the caller's apps (structure only, never entries) as a draft template under their name. `warnings`
 * are build rules the app does not follow (it still works); `skipped` are components that could not be exported.
 * 400 { error, errors } when the app would not make a working template or its layout is its template's; 404 when there
 * is no such app.
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const body = (await jsonObject(req)) as { appSlug?: unknown; name?: unknown; description?: unknown; goodFor?: unknown; category?: unknown } | null;
  if (!body || typeof body.appSlug !== "string" || !SLUG.test(body.appSlug)) return badRequest("appSlug: the slug of one of your apps");
  if (body.name !== undefined && (typeof body.name !== "string" || body.name.trim().length < 1 || body.name.length > 60)) return badRequest("name: 1 to 60 characters");
  if (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 300)) return badRequest("description: up to 300 characters");
  if (body.goodFor !== undefined && (typeof body.goodFor !== "string" || body.goodFor.length > GOOD_FOR_MAX)) return badRequest(`goodFor: up to ${GOOD_FOR_MAX} characters`);
  if (body.category !== undefined && !isTemplateCategory(body.category)) return badRequest(`category: one of ${TEMPLATE_CATEGORIES.join(", ")}`);
  const [access, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  const exported = await exportAppSpec(tenantId, body.appSlug);
  if (!exported) return NextResponse.json({ error: "App not found" }, { status: 404 });
  if (exported.fixed) return badRequest(LAYOUT_FIXED_EXPORT_REASON);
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
