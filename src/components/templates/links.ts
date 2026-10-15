/** Small helpers the template pages, cards and the publish flow share; free of the preview, so client code can import them. */
import type { TemplateCategory } from "@/lib/db/schema";
import { TEMPLATE_CATEGORIES } from "@storelah/shared/domain/enums";

export const templateHref = (slug: string) => `/templates/${slug}`;

/** The gallery's line under its title (the page and its loading state). */
export const TEMPLATES_INTRO = "Start an app from one of these. You get its tables and views; the entries are yours to add.";

/** The gallery narrowed by a chip: a category, or the reader's own ("yours"); everything for none or "all". */
export const templatesHref = (filter?: string | null) =>
  filter && filter !== "all" ? `/templates?category=${encodeURIComponent(filter)}` : "/templates";

/** The categories in the order the chips and the publish dialog list them. */
export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  health: "Health & fitness",
  money: "Money",
  business: "Business",
  travel: "Travel",
  habits: "Habits",
  other: "Other",
};

export const categoryOptions = TEMPLATE_CATEGORIES.map((value) => ({ value, label: TEMPLATE_CATEGORY_LABELS[value] }));

/** Where the publish flow leaves the components an export had to leave out, for the draft's page to show. */
export const skippedKey = (slug: string) => `template-skipped:${slug}`;

/** "Adopted 12 times", "Adopted once", or "New" before anyone has. */
export function adoptedLabel(count: number) {
  return count === 1 ? "Adopted once" : count > 1 ? `Adopted ${count.toLocaleString("en")} times` : "New";
}
