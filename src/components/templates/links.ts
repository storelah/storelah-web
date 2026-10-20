/** Small helpers the template pages, cards and the publish flow share; free of the preview, so client code can import them. */

// The category names, the publish form's choices, the gallery's intro and a card's meta row are shared with the phone app.
export {
  cardMeta,
  categoryOptions,
  TEMPLATE_CATEGORY_LABELS,
  TEMPLATES_INTRO,
  usesLabel,
} from "@storelah/shared/templates/gallery";

export const templateHref = (slug: string) => `/templates/${slug}`;

/** The gallery narrowed by a chip: a category, or the reader's own ("yours"); everything for none or "all". */
export const templatesHref = (filter?: string | null) =>
  filter && filter !== "all" ? `/templates?category=${encodeURIComponent(filter)}` : "/templates";

/** Where the publish flow leaves the components an export had to leave out, for the draft's page to show. */
export const skippedKey = (slug: string) => `template-skipped:${slug}`;
