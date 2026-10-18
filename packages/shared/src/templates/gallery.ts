/**
 * The pure half of a template gallery (/templates, the Build page's shelf): the chip values, the order Storelah's
 * starters and specific templates are listed in, and the chips that filter a list. The web's
 * src/components/templates/gallery.ts adds the reads (the cached published list, the reader's own).
 */
import { TEMPLATE_CATEGORIES, type TemplateCategory } from "../domain/enums";

/** The categories in the order the chips and the publish dialog list them, by what each chip says. */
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

/** The gallery's line under its title (the web page and its loading state, the Expo app's gallery). */
export const TEMPLATES_INTRO =
  "Start an app from one of these. You get its tables and views; the entries are yours to add.";

/** "Adopted 12 times", "Adopted once", or "New" before anyone has. */
export function adoptedLabel(count: number): string {
  return count === 1 ? "Adopted once" : count > 1 ? `Adopted ${count.toLocaleString("en")} times` : "New";
}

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

type Listed = { starter: boolean; isDefault: boolean; category: TemplateCategory };

/**
 * What the gallery shows for the chip `asked`: the published list in gallery order (starterFirst), its chips
 * ("Starters" when any starter is listed), the chip in effect (one that went away, such as "Yours" after the last of
 * the reader's own was deleted, falls back to "All") and the templates that chip lists.
 */
export function galleryView<T extends Listed>(
  published: T[],
  mine: T[],
  asked: string,
  { labels = TEMPLATE_CATEGORY_LABELS }: { labels?: Record<TemplateCategory, string> } = {},
): { chips: GalleryChip[]; active: string; shown: T[] } {
  const listed = starterFirst(published);
  const chips = galleryChips(listed, mine, { starters: listed.some((t) => t.starter), labels });
  const active = chips.some(({ value }) => value === asked) ? asked : ALL;
  const shown =
    active === YOURS
      ? mine
      : active === STARTERS
        ? listed.filter((t) => t.starter)
        : active === ALL
          ? listed
          : listed.filter((t) => t.category === active);
  return { chips, active, shown };
}
