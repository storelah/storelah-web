/**
 * Storelah's published templates, cached across requests (Next's data cache, tag "templates"): every gallery
 * (/templates, the empty Apps page, the phone's) reads the same list, which changes only when the seed runs or a
 * template is deleted (making an app from one no longer counts it, round 93). The routes that change it call
 * templatesChanged(), so the next read is fresh; the
 * seed script runs outside the server, and other replicas keep their own cache, so entries also refresh after
 * REFRESH_S at the latest.
 *
 * Read as no one (`isMine` false): the list is the same for every reader.
 */
import { revalidateTag, unstable_cache } from "next/cache";
import { CATALOGUE_HEADER } from "@storelah/shared/blocks/catalogue";
import { minCatalogueOf } from "@storelah/shared/blocks/check";
import { CLIENT_HEADER } from "@storelah/shared/api/contracts";
import { listPublishedDetails, type TemplateDetail } from "./templates";

export const TEMPLATES_TAG = "templates";
const REFRESH_S = 60;

/** A published template with the catalogue a build must know to run it (minCatalogueOf), worked out as the cache loads. */
export type PublishedTemplate = TemplateDetail & { minCatalogue: number };

/**
 * Every published template with its spec, in list order (listPublishedDetails), from the cache when it has them. The key's
 * version moves with the entries' shape (v2: story and examples; v3: minCatalogue), so an entry cached before a deploy
 * is never read.
 */
export const cachedPublished: () => Promise<PublishedTemplate[]> = unstable_cache(
  async () => (await listPublishedDetails()).map((t) => ({ ...t, minCatalogue: minCatalogueOf(t.spec) })),
  ["templates:published:v3"],
  { tags: [TEMPLATES_TAG], revalidate: REFRESH_S },
);

/**
 * The catalogue version a request's build knows: its `x-catalogue`, 0 for a build that sends `x-client` without one,
 * and every version for the web, which sends neither.
 */
export function catalogueOf(headers: Pick<Headers, "get">): number {
  const raw = headers.get(CATALOGUE_HEADER);
  if (raw !== null) return /^\d{1,4}$/.test(raw.trim()) ? Number(raw.trim()) : 0;
  return headers.get(CLIENT_HEADER) ? 0 : Infinity;
}

/**
 * Whether a build on `catalogue` can't run a template (its spec needs more of the block catalogue): it isn't listed to
 * that build, and its page and its adoption answer as if it were gone.
 */
export const tooNewFor = (spec: Parameters<typeof minCatalogueOf>[0], catalogue: number): boolean => minCatalogueOf(spec) > catalogue;

/** The slugs of the published templates a build on `catalogue` can't run, from the shared cache. */
export function tooNew(published: readonly Pick<PublishedTemplate, "slug" | "minCatalogue">[], catalogue: number): Set<string> {
  return new Set(published.filter((t) => t.minCatalogue > catalogue).map((t) => t.slug));
}

/** After a write that changes what the galleries list: the next read goes to the database. Route handlers only. */
export function templatesChanged() {
  revalidateTag(TEMPLATES_TAG, { expire: 0 });
}
