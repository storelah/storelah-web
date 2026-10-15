// What the template screens read off a template (web src/components/templates/{TemplatePreview,describe}.tsx): its
// spec, and its Overview as cards computed from sample entries by the shared previewOverview. The cards only change
// with the spec (named by slug + updatedAt) or the day, and a gallery draws the same thumbs every time it scrolls back,
// so they are memoised for the session, a bounded number of them, today's only.
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { localToday } from "@storelah/shared/format";
import { previewOverview, type PreviewCard } from "@storelah/shared/templates/preview-overview";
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

/** The memo key of a template's spec: it never changes without updatedAt. */
export const specKey = (t: Pick<Template, "slug" | "updatedAt">) => `${t.slug}@${t.updatedAt}`;

const MEMO = new Map<string, PreviewCard[]>();
const MEMO_MAX = 120;
let memoDay = "";

/** The Overview's cards for `spec` (the top of the page for a thumb), memoised under `key` when one is given. */
export function previewCards(spec: TemplateSpec, today: string, thumb: boolean, key?: string): PreviewCard[] {
  if (!key) return previewOverview(spec, today, { thumb });
  if (today !== memoDay) {
    MEMO.clear();
    memoDay = today;
  }
  const k = `${key}|${thumb ? "thumb" : "full"}`;
  let cards = MEMO.get(k);
  if (!cards) {
    cards = previewOverview(spec, today, { thumb });
    if (MEMO.size >= MEMO_MAX) {
      // The oldest entry goes first: a Map iterates in insertion order.
      const [oldest] = MEMO.keys();
      MEMO.delete(oldest);
    }
    MEMO.set(k, cards);
  }
  return cards;
}
