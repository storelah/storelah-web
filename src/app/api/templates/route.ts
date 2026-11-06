import { NextResponse, type NextRequest } from "next/server";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { guardApi } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { ended, PUBLISHING_ENDED } from "@/lib/ended";
import { cachedPublished, catalogueOf, tooNew } from "@/lib/templates/cache";
import { listPublished } from "@/lib/templates/templates";

/**
 * GET [?detail=1] -> { templates: TemplateSummary[], mine: [] }
 * `templates`: Storelah's published ones, in the order they were seeded (today Expenses, then To-do).
 * `mine`: always empty, as no one's own template is listed any more; kept for older phone builds, which read it.
 * `?detail=1` gives each with its spec (TemplateDetail), for a client that draws the templates itself (the Expo app),
 * from the gallery's shared cache (cachedPublished, refreshed by templatesChanged()).
 * A build that knows less of the block catalogue than a template needs (`x-catalogue`, catalogueOf) isn't sent it,
 * after the shared cache; the web sends no catalogue and sees every template. An older build that knows too little for
 * Expenses gets an empty list, never an error.
 */
export async function GET(req: NextRequest) {
  const denied = await guardApi();
  if (denied) return denied;
  const tenantId = await currentTenantId();
  const detail = req.nextUrl.searchParams.get("detail") === "1";
  const catalogue = catalogueOf(req.headers);
  if (detail) {
    const published = await cachedPublished();
    const hidden = tooNew(published, catalogue);
    const body = { templates: published.filter((t) => !hidden.has(t.slug)), mine: [] } satisfies ResponseOf<"templates">;
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  }
  const [templates, published] = await Promise.all([listPublished(tenantId), Number.isFinite(catalogue) ? cachedPublished() : Promise.resolve([])]);
  const hidden = tooNew(published, catalogue);
  return NextResponse.json({ templates: templates.filter((t) => !hidden.has(t.slug)), mine: [] } satisfies ResponseOf<"templates">, { headers: { "cache-control": "no-store" } });
}

/** POST: refused for everyone. People no longer make templates from their apps; Storelah lists only its own. */
export function POST() {
  return ended(PUBLISHING_ENDED);
}
