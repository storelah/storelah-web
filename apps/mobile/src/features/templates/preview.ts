// What the template screens read off a template (web src/components/templates/{TemplatePreview,describe}.tsx): its
// spec, the key its Overview's cards are memoised under (the shared previewOverview), and the day they are drawn for.
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { localToday } from "@storelah/shared/format";
import type { TemplateSpec } from "@storelah/shared/templates/spec";

export type Template = ResponseOf<"templates">["templates"][number];

/**
 * The day the sample entries are dated around. Previews are made-up data with no account behind them, so the phone's
 * day in the app time zone stands in for a server's; it only moves where the samples fall.
 */
export const previewToday = (): string => localToday();

/** The template's spec, when the response carried one (`?detail=1`, or a single template). The server validated it. */
export function specOf(t: Pick<Template, "spec">): TemplateSpec | null {
  const s = t.spec as Partial<TemplateSpec> | null | undefined;
  return s && typeof s === "object" && Array.isArray(s.collections) && Array.isArray(s.components)
    ? (s as TemplateSpec)
    : null;
}

/** The memo key of a template's spec (previewOverview's memoKey): it never changes without updatedAt. */
export const specKey = (t: Pick<Template, "slug" | "updatedAt">) => `${t.slug}@${t.updatedAt}`;
