// The first open's card steps show Expenses' Overview on the sample account's data (board v127 round 96, poc.html
// onbLend/onbGive): from "Tap Expenses" to "Go back", Expenses' Overview draws the template's own sample (the
// published preview's, previewOverview) instead of the person's. Lent for display only: the person's data is never
// read into it nor written over (their cache stays as it is), and the moment the guide moves past those steps or ends,
// the page draws their own again, before any other screen does.
import { useMemo } from "react";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import { AINA_ADDED, AINA_SPENDING, aina, TODAY } from "@storelah/shared/templates/expenses-sample";
import { previewOverview } from "@storelah/shared/templates/preview-overview";
import type { TemplateSpec } from "@storelah/shared/templates/spec";

import type { AppBundle } from "@/lib/api/queries/apps";

import { EXPENSES_TEMPLATE, GUIDE_PAGE } from "./script";
import { useTour } from "./store";

type Overview = ResponseOf<"appData">;
type Comp = AppBundle["components"][number];

/** The key a template's card carries in its config (`pay_month`, `calendar` …), or null. */
export const cardKey = (config: unknown): string | null => {
  const key = (config as { key?: unknown } | null)?.key;
  return typeof key === "string" ? key : null;
};

/**
 * The sample account (Aina's month, on its own clock, 15 November 2026), as Expenses' template page draws it: the
 * server's template preview (src/lib/templates/defaults.ts), built here from the same shared sample.
 */
export const SAMPLE_SPEC: TemplateSpec = {
  ...EXPENSES_V2,
  preview: { today: TODAY, facts: aina(), records: { expenses: AINA_SPENDING }, added: { expenses: AINA_ADDED } },
};

/** The sample's Overview for these components of an Expenses app: each card's data by its key (or its title). */
export function lentOverview(components: readonly Comp[], today: string = TODAY): Overview {
  const cards = previewOverview(SAMPLE_SPEC, today, { memoKey: "guide:expenses" });
  const byKey = new Map(cards.map((c) => [cardKey(c.comp.config) ?? c.comp.title, c.result]));
  return {
    components: Object.fromEntries(
      components.flatMap((comp) => {
        const result = byKey.get(cardKey(comp.config) ?? comp.title) ?? byKey.get(comp.title);
        return result ? [[comp.id, result]] : [];
      }),
    ),
    today,
    filters: [],
  };
}

/** Whether the guide lends Expenses' Overview the sample now: from "Tap Expenses" to "Go back". */
export const useLending = (): boolean => useTour((s) => s.on && !!s.next && GUIDE_PAGE.includes(s.next));

/**
 * The sample's Overview for `bundle` while the guide lends it (an Expenses app on its card steps), else undefined. A
 * card the sample has nothing for (its forms) keeps what `own` has for it, so nothing turns into an error meanwhile.
 */
export function useLentOverview(
  bundle: AppBundle,
  components: readonly Comp[],
  own: Overview | undefined,
): Overview | undefined {
  const lending = useLending() && bundle.app.templateSlug === EXPENSES_TEMPLATE;
  // Made once per lending, on the sample's own day: it never changes while it is shown.
  return useMemo(() => {
    if (!lending) return undefined;
    const lent = lentOverview(components);
    return { ...lent, components: { ...own?.components, ...lent.components } };
  }, [lending, components, own]);
}
