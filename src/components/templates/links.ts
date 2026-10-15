/** Small helpers the template pages, cards and the publish flow share; free of the preview, so client code can import them. */

export const templateHref = (slug: string) => `/templates/${slug}`;

/** The gallery's line under its title (the page and its loading state). */
export const TEMPLATES_INTRO = "Start an app from one of these. You get its tables and views; the entries are yours to add.";

/** The gallery narrowed by a chip: a category, or the reader's own ("yours"); everything for none or "all". */
export const templatesHref = (filter?: string | null) =>
  filter && filter !== "all" ? `/templates?category=${encodeURIComponent(filter)}` : "/templates";

// The category names and the publish form's choices are shared with the phone app.
export { TEMPLATE_CATEGORY_LABELS, categoryOptions } from "@storelah/shared/templates/gallery";

/** Where the publish flow leaves the components an export had to leave out, for the draft's page to show. */
export const skippedKey = (slug: string) => `template-skipped:${slug}`;

/** "Adopted 12 times", "Adopted once", or "New" before anyone has. */
export function adoptedLabel(count: number) {
  return count === 1 ? "Adopted once" : count > 1 ? `Adopted ${count.toLocaleString("en")} times` : "New";
}
