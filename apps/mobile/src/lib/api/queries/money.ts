// The money engine's two routes: an app's facts, which the change flows run the same engine over, and one change to them.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import type { CommandFacts } from "@storelah/shared/money/commands";

import { tintRows } from "@/store/tinted";

import { apiFetch, apiPost } from "../client";
import { qk } from "./keys";
import { invalidateRecords } from "./records";

/** GET /api/apps/:slug/money: the facts, read from one snapshot. They change with every command, so they're read afresh. */
export function useMoneyFacts(slug: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.money(slug),
    queryFn: () => apiFetch<ResponseOf<"money">>(routes.money(slug)),
    select: (res) => res.facts as CommandFacts,
    enabled: enabled && slug !== "",
    staleTime: 0,
  });
}

export type MoneyCommand = RequestOf<"numbers">["command"];

/**
 * POST /api/apps/:slug/numbers: the engine's refusal comes back in words. Everything cached under the app recounts, its
 * tables and its lines in Notifications too, and the rows it touched are tinted.
 */
export function useNumbers(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (command: MoneyCommand) => apiPost<ResponseOf<"numbers">>(routes.numbers(slug), { command }),
    // Not waited for: she's on her way back while it recounts.
    onSuccess: (res) => {
      tintRows(res.rows ?? []);
      void qc.invalidateQueries({ queryKey: qk.app(slug) });
      void qc.invalidateQueries({ queryKey: qk.captureLogs });
      void invalidateRecords(qc);
    },
  });
}
