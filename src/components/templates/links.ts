/** Small helpers the template pages, cards and the publish flow share; free of the preview, so client code can import them. */
import type { TemplateSummary } from "@/lib/templates/templates";

export const templateHref = (slug: string) => `/docs/templates/${slug}`;

/** Where the publish flow leaves the components an export had to leave out, for the draft's page to show. */
export const skippedKey = (slug: string) => `template-skipped:${slug}`;

/** "by Storelah · adopted 12 times": who wrote it and how often it was taken. */
export function templateByline(t: Pick<TemplateSummary, "authorName" | "adoptCount">) {
  const adopted = t.adoptCount === 1 ? "adopted once" : t.adoptCount > 1 ? `adopted ${t.adoptCount.toLocaleString("en")} times` : null;
  return [`by ${t.authorName}`, adopted].filter(Boolean).join(" · ");
}
