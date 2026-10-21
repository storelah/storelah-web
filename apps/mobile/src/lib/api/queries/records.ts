import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch, apiPost } from "../client";
import { qk } from "./keys";
import { hideRows, restoreRows } from "./rows";

type Deleted = ResponseOf<"recordsDelete">;

/** After entries change in a collection (or in one not known here, without `collectionId`: every collection): its
 *  table and summary, the apps (record counts, overview cards) and every component (charts and tables read the same
 *  entries). Only mounted queries refetch; the rest go stale. */
export function invalidateRecords(client: QueryClient, collectionId?: string): Promise<void> {
  return Promise.all([
    client.invalidateQueries({ queryKey: collectionId ? qk.collection(collectionId) : qk.collections }),
    client.invalidateQueries({ queryKey: qk.apps }),
    client.invalidateQueries({ queryKey: qk.components }),
  ]).then(() => undefined);
}

/** POST /api/records {collectionId, data}: the typed-form path. A rejected entry throws an ApiFailure whose `errors`
 *  lists every validation message (the server stays authoritative over the app's own check). */
export function useAddRecord() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RequestOf<"records">) =>
      apiPost<Extract<ResponseOf<"records">, { ok: true }>>(routes.records(), body),
    onSuccess: (_res, body) => invalidateRecords(client, body.collectionId),
  });
}

/** POST /api/collections/:id/records/delete {ids} → {batchId, count}. The rows leave every cached table at once and
 *  come back if the server refuses; `batchId` is what `useRestoreRecords` undoes. */
export function useDeleteRecords(collectionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly string[]) => apiPost<Deleted>(routes.recordsDelete(collectionId), { ids }),
    onMutate: async (ids) => {
      await client.cancelQueries({ predicate: (q) => q.queryKey[2] === "rows" });
      return { snapshot: hideRows(client, ids) };
    },
    onError: (_e, _ids, ctx) => {
      if (ctx) restoreRows(client, ctx.snapshot);
    },
    onSettled: () => invalidateRecords(client, collectionId),
  });
}

/** POST /api/records/restore {batchId} → {restored}: Undo for a delete. 410 once the batch can no longer come back. */
export function useRestoreRecords(collectionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) => apiPost<ResponseOf<"recordsRestore">>(routes.recordsRestore(), { batchId }),
    onSettled: () => invalidateRecords(client, collectionId),
  });
}

type Changed = Extract<ResponseOf<"recordUpdate">, { ok: true }>;

/**
 * PATCH /api/records/:id {data}: changes some of an entry's values (Home's to-do check sets its status to the done
 * value). A refused change throws an ApiFailure with the validator's `errors`. Every list of the table reads again
 * after it, whichever way it went.
 */
export function useUpdateRecord(collectionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: RequestOf<"recordUpdate">["data"] }) =>
      apiFetch<Changed>(routes.record(id), { method: "PATCH", body: JSON.stringify({ data }) }),
    onSettled: () => invalidateRecords(client, collectionId),
  });
}
