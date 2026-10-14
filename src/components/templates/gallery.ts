/**
 * What a template gallery (/templates, the Build page's shelf) reads: the published templates as the reader may see
 * them (a visitor reads as no one), the reader's own (drafts included; none for a visitor), and the chips that filter
 * them. Server only (it reads the database).
 */
import { TEMPLATE_CATEGORIES } from "@storelah/shared/domain/enums";
import { pageMember } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { cachedPublished } from "@/lib/templates/cache";
import { listMineDetails, type TemplateDetail } from "@/lib/templates/templates";
import type { ChipItem } from "./CategoryChips";
import { TEMPLATE_CATEGORY_LABELS } from "./links";

export const ALL = "all";
export const YOURS = "yours";
/** The gallery's chip for Storelah's general bases (the Build page lists them too). */
export const STARTERS = "starters";

/**
 * Gallery order: Storelah's starters (general bases), then its specific templates, then the community's (each kept in
 * list order). The Build page shows the first two groups, /templates all three.
 */
export function starterFirst<T extends { starter: boolean; isDefault: boolean }>(published: T[]): T[] {
  const rank = (t: T) => (t.starter ? 0 : t.isDefault ? 1 : 2);
  return [...published].sort((a, b) => rank(a) - rank(b));
}

/** Storelah's own templates, starters first: the Build page's grid. */
export const builtIn = <T extends { starter: boolean; isDefault: boolean }>(published: T[]): T[] => starterFirst(published.filter((t) => t.isDefault));

/** Published templates split: the specific ones and the starters. */
export function splitStarters<T extends { starter: boolean }>(published: T[]): { specific: T[]; starters: T[] } {
  return { specific: published.filter((t) => !t.starter), starters: published.filter((t) => t.starter) };
}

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
  const used = new Set(listed.map((t) => t.category));
  return [
    { value: ALL, label: "All" },
    ...(starters ? [{ value: STARTERS, label: "Starters" }] : []),
    ...TEMPLATE_CATEGORIES.filter((c) => used.has(c)).map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] })),
    ...(mine.length ? [{ value: YOURS, label: "Yours" }] : []),
  ];
}
