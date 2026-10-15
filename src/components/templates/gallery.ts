/**
 * What a template gallery (/templates, the Build page's shelf) reads: the published templates as the reader may see
 * them (a visitor reads as no one), the reader's own (drafts included; none for a visitor), and the chips that filter
 * them. Server only (it reads the database).
 */
import { galleryChips as sharedChips } from "@storelah/shared/templates/gallery";
import { pageMember } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { cachedPublished } from "@/lib/templates/cache";
import { listMineDetails, type TemplateDetail } from "@/lib/templates/templates";
import type { ChipItem } from "./CategoryChips";
import { TEMPLATE_CATEGORY_LABELS } from "./links";

// The chip values, the gallery order and the chips are pure and live in the shared package; the reads stay here.
export * from "@storelah/shared/templates/gallery";

/**
 * Never fails the page: a gallery that cannot be read is an empty one, and the reason goes to the server log. The
 * published list comes from the shared cache (cachedPublished); the reader's own (`mine`, drafts included) is read
 * per request, and only when asked for, so a page without "Yours" skips the session lookup.
 */
export async function readGallery({ mine: withMine = true } = {}): Promise<{ published: TemplateDetail[]; mine: TemplateDetail[] }> {
  try {
    const [published, mine] = await Promise.all([cachedPublished(), withMine ? readMine() : []]);
    if (!mine.length) return { published, mine };
    // The cached list reads as no one: mark the reader's own published ones, as a read under their tenant would.
    const own = new Set(mine.map((t) => t.slug));
    return { published: published.map((t) => (own.has(t.slug) ? { ...t, isMine: true } : t)), mine };
  } catch (e) {
    console.error("Template gallery could not be read:", e);
    return { published: [], mine: [] };
  }
}

/** The reader's own templates; none for a visitor. */
async function readMine(): Promise<TemplateDetail[]> {
  if (!(await pageMember())) return [];
  return listMineDetails(await currentTenantId());
}

/**
 * "All", "Starters" when `starters` is set, the categories that have a template in `listed` (in their fixed order),
 * then "Yours" when `mine` has any.
 */
export function galleryChips(listed: TemplateDetail[], mine: TemplateDetail[] = [], { starters = false } = {}): ChipItem[] {
  return sharedChips(listed, mine, { starters, labels: TEMPLATE_CATEGORY_LABELS });
}
