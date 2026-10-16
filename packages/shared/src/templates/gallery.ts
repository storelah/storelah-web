/**
 * The pure half of a template gallery (/templates, the Build page's shelf): the chip values, the order Storelah's
 * starters and specific templates are listed in, and the chips that filter a list. The web's
 * src/components/templates/gallery.ts adds the reads (the cached published list, the reader's own).
 */
import { TEMPLATE_CATEGORIES, type TemplateCategory } from "../domain/enums";

/** A filter chip: its value and what it says. */
export type GalleryChip = { value: string; label: string };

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
export const builtIn = <T extends { starter: boolean; isDefault: boolean }>(published: T[]): T[] =>
  starterFirst(published.filter((t) => t.isDefault));

/** Published templates split: the specific ones and the starters. */
export function splitStarters<T extends { starter: boolean }>(published: T[]): { specific: T[]; starters: T[] } {
  return { specific: published.filter((t) => !t.starter), starters: published.filter((t) => t.starter) };
}

/**
 * "All", "Starters" when `starters` is set, the categories that have a template in `listed` (in their fixed order,
 * named by `labels`), then "Yours" when `mine` has any.
 */
export function galleryChips(
  listed: { category: TemplateCategory }[],
  mine: unknown[],
  { starters = false, labels }: { starters?: boolean; labels: Record<TemplateCategory, string> },
): GalleryChip[] {
  const used = new Set(listed.map((t) => t.category));
  return [
    { value: ALL, label: "All" },
    ...(starters ? [{ value: STARTERS, label: "Starters" }] : []),
    ...TEMPLATE_CATEGORIES.filter((c) => used.has(c)).map((c) => ({ value: c, label: labels[c] })),
    ...(mine.length ? [{ value: YOURS, label: "Yours" }] : []),
  ];
}

/** What each category is called, in the order the chips and the publish form list them. */
export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  health: "Health & fitness",
  money: "Money",
  business: "Business",
  travel: "Travel",
  habits: "Habits",
  other: "Other",
};

/** The publish form's category choices. */
export const categoryOptions = TEMPLATE_CATEGORIES.map((value) => ({ value, label: TEMPLATE_CATEGORY_LABELS[value] }));
