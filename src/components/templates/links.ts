/** Small helpers the template pages and cards share; free of the preview, so client code can import them. */

// The category names, the gallery's intro and a card's meta row are shared with the phone app.
export {
  cardMeta,
  TEMPLATE_CATEGORY_LABELS,
  TEMPLATES_INTRO,
  usesLabel,
} from "@storelah/shared/templates/gallery";

export const templateHref = (slug: string) => `/templates/${slug}`;

/** The gallery narrowed by a chip: a category, or the reader's own ("yours"); everything for none or "all". */
export const templatesHref = (filter?: string | null) =>
  filter && filter !== "all" ? `/templates?category=${encodeURIComponent(filter)}` : "/templates";
