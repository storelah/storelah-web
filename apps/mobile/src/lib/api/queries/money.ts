// The money engine's two routes: an app's facts, which the change flows run the same engine over, and one change to them.
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import type { CommandFacts } from "@storelah/shared/money/commands";
import type { MoneyFacts } from "@storelah/shared/money/values";

import { findRows } from "@/store/row-in";

import { apiFetch, apiPost } from "../client";
import { qk } from "./keys";
import { invalidateRecords } from "./records";

/** The facts' read, for `useQuery` or `useQueries` (Home's Up next reads every money app's). */
export const moneyFactsQuery = (slug: string, enabled = true) => ({
  queryKey: qk.money(slug),
  queryFn: () => apiFetch<ResponseOf<"money">>(routes.money(slug)),
  select: (res: ResponseOf<"money">) => res.facts as CommandFacts,
  enabled: enabled && slug !== "",
  staleTime: 0,
});

/**
 * Several money apps' facts, in the order of `slugs` (Home's Up next): combined into one list that only changes when one
 * of them does, and whether any is still on its way (one that failed, or waits for the network, isn't waited for).
 */
export function useMoneyFactsOf(slugs: readonly string[]) {
  return useQueries({ queries: slugs.map((slug) => moneyFactsQuery(slug)), combine: combineFacts });
}

const combineFacts = (results: { data?: MoneyFacts; isLoading: boolean }[]) => ({
  facts: results.map((r) => r.data),
  waiting: results.some((r) => r.isLoading),
});

/** GET /api/apps/:slug/money: the facts, read from one snapshot. They change with every command, so they're read afresh. */
export function useMoneyFacts(slug: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery(moneyFactsQuery(slug, enabled));
}

export type MoneyCommand = RequestOf<"numbers">["command"];

/**
 * POST /api/apps/:slug/numbers: the engine's refusal comes back in words. Everything cached under the app recounts, its
 * tables and its lines in Notifications too, and the rows it touched rise in on Data (round 94, `poc.html` r94Find).
 */
export function useNumbers(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (command: MoneyCommand) => apiPost<ResponseOf<"numbers">>(routes.numbers(slug), { command }),
    // Not waited for: she's on her way back while it recounts.
    onSuccess: (res) => {
      findRows(res.rows ?? []);
      void qc.invalidateQueries({ queryKey: qk.captureLogs });
      void invalidateRecords(qc);
    },
  });
}
