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

/** Never fails the page: a gallery that cannot be read is an empty one. */
export async function readGallery({ mine: withMine = true } = {}): Promise<{ published: TemplateDetail[]; mine: TemplateDetail[] }> {
  try {
    if (!(await pageMember())) return { published: await listPublishedDetails(), mine: [] };
    const tenantId = await currentTenantId();
    const [published, mine] = await Promise.all([listPublishedDetails(tenantId), withMine ? listMineDetails(tenantId) : []]);
    return { published, mine };
  } catch {
    return { published: [], mine: [] };
  }
}

/** "All", the categories that have a published template (in their fixed order), then "Yours" when `mine` has any. */
export function galleryChips(published: TemplateDetail[], mine: TemplateDetail[] = []): ChipItem[] {
  const used = new Set(published.map((t) => t.category));
  return [
    { value: ALL, label: "All" },
    ...TEMPLATE_CATEGORIES.filter((c) => used.has(c)).map((c) => ({ value: c, label: TEMPLATE_CATEGORY_LABELS[c] })),
    ...(mine.length ? [{ value: YOURS, label: "Yours" }] : []),
  ];
}
