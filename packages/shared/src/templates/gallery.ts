/**
 * The pure half of a template gallery (/templates, the empty Apps page and Home): which of Storelah's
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
export const TEMPLATES_INTRO = "Ready-made apps from Storelah.";

/**
 * Storelah's templates the galleries list, in order: Expenses, then To-do. Storelah lists only templates it has
 * verified, one at a time (docs/architecture/template-foundation.md, "Expenses only"); the seed takes the others off
 * the gallery, and apps made from them keep working.
 */
export const FEATURED_TEMPLATE_SLUGS = ["personal-finance", "todo"] as const;

/** Storelah's featured templates out of a published list, in FEATURED_TEMPLATE_SLUGS order; nothing else. */
export function featured<T extends { slug: string; isDefault: boolean }>(published: T[]): T[] {
  const bySlug = new Map(published.filter((t) => t.isDefault).map((t) => [t.slug, t]));
  return FEATURED_TEMPLATE_SLUGS.flatMap((slug) => {
    const t = bySlug.get(slug);
    return t ? [t] : [];
  });
}

/**
 * What a card and a template's page say beside the author: "New", as the approved design has it (poc.html's template
 * screen, "Storelah · New"): the owner's decision of 2026-11-04. Since round 93 (the founder, 6 Dec: "remove that for
 * all apps") nothing counts adoptions any more, and the server no longer sends a count.
 */
export function usesLabel(): string {
  return "New";
}

type Credited = { isDefault: boolean; authorName: string; status: string };

/** The name Storelah's own templates are credited to on a card, next to its avatar and the verified badge. */
export const STORELAH_AUTHOR = "Storelah";

/**
 * Who a card credits: Storelah (`official`, with its avatar and the verified badge) for one of its own templates, a
 * template with no workspace (`isDefault`); for anyone else's, their name as they gave it and its initial, never a
 * badge, even when they named themselves "Storelah".
 */
export type CardAuthor = { name: string; official: boolean; initial: string };

/** A card's meta row: the author on the left (CardAuthor), on the right "Draft" or "New" (usesLabel). */
export function cardMeta(t: Credited): { author: CardAuthor; uses: string } {
  const official = t.isDefault;
  const name = official ? STORELAH_AUTHOR : t.authorName.trim() || "Someone";
  return {
    author: { name, official, initial: official ? "S" : (Array.from(t.authorName.trim())[0] ?? "").toUpperCase() || "?" },
    uses: t.status === "draft" ? "Draft" : usesLabel(),
  };
}

/** The one line under a template's name on its page: "Storelah · New" for Storelah's, "Ada · New" for someone's, or "Draft by Ada". */
export function bylineOf(t: Credited): string {
  if (t.status === "draft") return `Draft by ${t.authorName}`;
  return `${t.isDefault ? STORELAH_AUTHOR : t.authorName} · ${usesLabel()}`;
}

/** A filter chip: its value and what it says. */
export type GalleryChip = { value: string; label: string };

export const ALL = "all";
export const YOURS = "yours";

/**
 * What the gallery shows for the chip `asked`: Storelah's featured template (featured), the chips ("All", then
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
