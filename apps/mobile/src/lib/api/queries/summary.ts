import { useQueries, useQuery } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type CollectionSummary = ResponseOf<"collectionSummary">;

/** While entries are still being filled in, how often the summary looks again. The capture follower invalidates the
 *  collection when one lands; this is the fallback for one routed from another device. */
export const PENDING_POLL_MS = 5000;

/** GET /api/collections/:id/summary: how many entries the "My data" table shows, the ones still on their way in
 *  (drawn as pending rows above it), and today's entries with the day's total (Home's Today card). */
export function useCollectionSummary(collectionId: string) {
  return useQuery({
    queryKey: qk.collectionSummary(collectionId),
    queryFn: () => apiFetch<CollectionSummary>(routes.collectionSummary(collectionId)),
    enabled: collectionId !== "",
    refetchInterval: (q) => (q.state.data?.pending.length ? PENDING_POLL_MS : false),
  });
}

/**
 * How many entries the tables `collectionIds` hold in all (Home's "Recently added · 72"): each table's summary, under
 * the key its own page reads it by. Null until every one is read.
 */
export function useCollectionTotals(collectionIds: readonly string[]): number | null {
  return useQueries({
    queries: collectionIds.map((id) => ({
      queryKey: qk.collectionSummary(id),
      queryFn: () => apiFetch<CollectionSummary>(routes.collectionSummary(id)),
    })),
    combine: (reads) => (reads.every((r) => r.data) ? reads.reduce((sum, r) => sum + (r.data?.total ?? 0), 0) : null),
  });
}
