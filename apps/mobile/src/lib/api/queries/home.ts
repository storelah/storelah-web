// Home's apps page (GET /api/home/now, docs/architecture/notifications.md): what every app's notification rules hold now,
// overdue first, and each app's card. It is worked out afresh on the server, so it is read whenever entries change
// (invalidateRecords); a tick or a delete takes its line off at once, and puts it back if the server refuses.
import { useQuery, type QueryClient } from "@tanstack/react-query";

import type { HomeNowResponse } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type { HomeNowResponse };
export type DueLine = HomeNowResponse["entries"][number];

/** GET /api/home/now. */
export function useHomeNow({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.homeNow,
    queryFn: () => apiFetch<HomeNowResponse>(routes.homeNow()),
    enabled,
  });
}

/**
 * Takes off the lines a change ends: an entry deleted (`data` absent), or ticked (its line's `doneField` set to true).
 * Returns what was there, for `restoreDueLines`, or undefined when nothing changed.
 */
export function hideDueLines(
  client: QueryClient,
  ids: readonly string[],
  data?: Readonly<Record<string, unknown>>,
): HomeNowResponse | undefined {
  const before = client.getQueryData<HomeNowResponse>(qk.homeNow);
  if (!Array.isArray(before?.entries)) return undefined;
  const ends = (line: DueLine) =>
    !!line.recordId && ids.includes(line.recordId) && (!data || (!!line.doneField && data[line.doneField] === true));
  const entries = before.entries.filter((line) => !ends(line));
  if (entries.length === before.entries.length) return undefined;
  // A read on its way would put the line back: dropped, in the same step, so this stays synchronous. The change's own
  // settling reads it again (invalidateRecords). Only Home's lines: the reads under them (To-do's far days) keep theirs.
  void client.cancelQueries({ queryKey: qk.homeNow, exact: true });
  client.setQueryData<HomeNowResponse>(qk.homeNow, { ...before, entries });
  return before;
}

/** Puts back what hideDueLines took off, when the server refused the change. */
export function restoreDueLines(client: QueryClient, before: HomeNowResponse | undefined) {
  if (before) client.setQueryData(qk.homeNow, before);
}
