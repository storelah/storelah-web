/**
 * What a template gallery (/templates, the Build page's shelf) reads: the published templates as the reader may see
 * them (a visitor reads as no one), the reader's own (drafts included; none for a visitor), and the chips that filter
 * them. Server only (it reads the database).
 */
import { TEMPLATE_CATEGORIES } from "@/lib/db/schema";
import { pageMember } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { listMineDetails, listPublishedDetails, type TemplateDetail } from "@/lib/templates/templates";
import type { ChipItem } from "./CategoryChips";
import { TEMPLATE_CATEGORY_LABELS } from "./links";

export const ALL = "all";
export const YOURS = "yours";
/** The gallery's chip for Storelah's general bases (the Build page lists them too). */
export const STARTERS = "starters";

/** Published templates split: the specific ones (the gallery's main content) and the starters. */
export function splitStarters<T extends { starter: boolean }>(published: T[]): { specific: T[]; starters: T[] } {
  return { specific: published.filter((t) => !t.starter), starters: published.filter((t) => t.starter) };
}

/** Never fails the page: a gallery that cannot be read is an empty one, and the reason goes to the server log. */
export async function readGallery({ mine: withMine = true } = {}): Promise<{ published: TemplateDetail[]; mine: TemplateDetail[] }> {
  try {
    if (!(await pageMember())) return { published: await listPublishedDetails(), mine: [] };
    const tenantId = await currentTenantId();
    const [published, mine] = await Promise.all([listPublishedDetails(tenantId), withMine ? listMineDetails(tenantId) : []]);
    return { published, mine };
  } catch (e) {
    console.error("Template gallery could not be read:", e);
    return { published: [], mine: [] };
  }
}

/**
 * "All", "Starters" when `starters` is set, the categories that have a specific template (in their fixed order), then
 * "Yours" when `mine` has any. `specific` holds no starters (splitStarters).
 */
export function galleryChips(specific: TemplateDetail[], mine: TemplateDetail[] = [], { starters = false } = {}): ChipItem[] {
  const used = new Set(specific.map((t) => t.category));
  return [
    { value: ALL, label: "All" },
    ...(starters ? [{ value: STARTERS, label: "Starters" }] : []),
    ...TEMPLATE_CATEGORIES.filter((c) => used.has(c)).map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] })),
    ...(mine.length ? [{ value: YOURS, label: "Yours" }] : []),
  ];
}
