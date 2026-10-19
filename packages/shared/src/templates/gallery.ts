/**
 * The pure half of a template gallery (/templates, the Build page's shelf, the empty Apps page): which of Storelah's
 * templates are listed and in what order, the chips over the gallery, and how a card's meta row reads. The web's
 * src/components/templates/gallery.ts adds the reads (the cached published list, the reader's own).
 */
import { TEMPLATE_CATEGORIES, type TemplateCategory } from "../domain/enums";

/** The categories in the order the publish dialog lists them, by what each says. */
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

/** The gallery's line under its title (the web page and its loading state, the Expo app's gallery): what a template is. */
export const TEMPLATES_INTRO = "Ready-made apps. Pick one and start adding. Each comes with its tables and charts.";

/**
 * The six of Storelah's templates the galleries list, in this order. Every other default stays seeded and published
 * (apps made from it, a link to its page and adopting it keep working); it is only left out of the lists.
 */
export const FEATURED_TEMPLATE_SLUGS = [
  "gym-dashboard",
  "todo-list",
  "work-list",
  "personal-finance",
  "medication-schedule",
  "booth-orders",
] as const;

/** Storelah's featured templates out of a published list, in FEATURED_TEMPLATE_SLUGS order; nothing else. */
export function featured<T extends { slug: string; isDefault: boolean }>(published: T[]): T[] {
  const bySlug = new Map(published.filter((t) => t.isDefault).map((t) => [t.slug, t]));
  return FEATURED_TEMPLATE_SLUGS.flatMap((slug) => {
    const t = bySlug.get(slug);
    return t ? [t] : [];
  });
}

/** Storelah's own templates as the Build page's grid and the empty Apps page list them: the featured six. */
export const builtIn = featured;

/** How many apps were made from a template, in plain words: "14 uses", "1 use", or "New" before anyone has. */
export function usesLabel(count: number): string {
  return count === 1 ? "1 use" : count > 1 ? `${count.toLocaleString("en")} uses` : "New";
}

type Credited = { isDefault: boolean; authorName: string; status: string; adoptCount: number };

/** The name Storelah's own templates are credited to on a card, next to its avatar and the verified badge. */
export const STORELAH_AUTHOR = "Storelah";

/**
 * Who a card credits: Storelah (`official`, with its avatar and the verified badge) for one of its own templates, a
 * template with no workspace (`isDefault`); for anyone else's, their name as they gave it and its initial, never a
 * badge, even when they named themselves "Storelah".
 */
export type CardAuthor = { name: string; official: boolean; initial: string };

/** A card's meta row: the author on the left (CardAuthor), on the right "Draft" or how often it was used (usesLabel). */
export function cardMeta(t: Credited): { author: CardAuthor; uses: string } {
  const official = t.isDefault;
  const name = official ? STORELAH_AUTHOR : t.authorName.trim() || "Someone";
  return {
    author: { name, official, initial: official ? "S" : (Array.from(t.authorName.trim())[0] ?? "").toUpperCase() || "?" },
    uses: t.status === "draft" ? "Draft" : usesLabel(t.adoptCount),
  };
}

/** The one line under a template's name on its page: "14 uses" for Storelah's, "Ada · 3 uses" for someone's, or "Draft by Ada". */
export function bylineOf(t: Credited): string {
  if (t.status === "draft") return `Draft by ${t.authorName}`;
  return t.isDefault ? usesLabel(t.adoptCount) : `${t.authorName} · ${usesLabel(t.adoptCount)}`;
}

/** A filter chip: its value and what it says. */
export type GalleryChip = { value: string; label: string };

export const ALL = "all";
export const YOURS = "yours";

/**
 * What the gallery shows for the chip `asked`: Storelah's featured templates (featured), the chips ("All", then
 * "Yours" when the reader has templates of their own), the chip in effect (anything not offered, such as "Yours"
 * after the last of the reader's own was deleted or an old category link, falls back to "All") and what it lists.
 */
export function galleryView<T extends { slug: string; isDefault: boolean }>(
  published: T[],
  mine: T[],
  asked: string,
): { chips: GalleryChip[]; active: string; shown: T[] } {
  const chips: GalleryChip[] = [{ value: ALL, label: "All" }, ...(mine.length ? [{ value: YOURS, label: "Yours" }] : [])];
  const active = chips.some(({ value }) => value === asked) ? asked : ALL;
  return { chips, active, shown: active === YOURS ? mine : featured(published) };
}
