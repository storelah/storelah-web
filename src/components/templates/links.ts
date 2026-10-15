/** Small helpers the template pages, cards and the publish flow share; free of the preview, so client code can import them. */
import { TEMPLATE_CATEGORIES } from "@storelah/shared/domain/enums";
import { TEMPLATE_CATEGORY_LABELS } from "@storelah/shared/templates/gallery";

// The category labels, the gallery's intro and the adoption line are shared with the Expo app's gallery.
export { adoptedLabel, TEMPLATE_CATEGORY_LABELS, TEMPLATES_INTRO } from "@storelah/shared/templates/gallery";

export const templateHref = (slug: string) => `/templates/${slug}`;

/** The gallery narrowed by a chip: a category, or the reader's own ("yours"); everything for none or "all". */
export const templatesHref = (filter?: string | null) =>
  filter && filter !== "all" ? `/templates?category=${encodeURIComponent(filter)}` : "/templates";

export const categoryOptions = TEMPLATE_CATEGORIES.map((value) => ({ value, label: TEMPLATE_CATEGORY_LABELS[value] }));

/** Where the publish flow leaves the components an export had to leave out, for the draft's page to show. */
export const skippedKey = (slug: string) => `template-skipped:${slug}`;
