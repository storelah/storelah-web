/**
 * The published templates, cached across requests (Next's data cache, tag "templates"): every gallery (/templates,
 * the Build page's shelf and starters, the empty Apps page) reads the same list, which changes only when a template
 * is published, unpublished, deleted or adopted (its count). Those routes call templatesChanged(), so the next read
 * is fresh; the seed script runs outside the server, and other replicas keep their own cache, so entries also
 * refresh after REFRESH_S at the latest.
 *
 * Read as no one (published rows only, `isMine` false): the list is the same for every reader and holds nobody's
 * drafts. A reader's own templates ("Yours") are read per request (gallery.ts), never from here.
 */
import { revalidateTag, unstable_cache } from "next/cache";
import { listPublishedDetails, type TemplateDetail } from "./templates";

export const TEMPLATES_TAG = "templates";
const REFRESH_S = 60;

/** Every published template with its spec, in list order (listPublishedDetails), from the cache when it has them. */
export const cachedPublished: () => Promise<TemplateDetail[]> = unstable_cache(() => listPublishedDetails(), ["templates:published:v1"], {
  tags: [TEMPLATES_TAG],
  revalidate: REFRESH_S,
});

/** After a write that changes what the galleries list: the next read goes to the database. Route handlers only. */
export function templatesChanged() {
  revalidateTag(TEMPLATES_TAG, { expire: 0 });
}
