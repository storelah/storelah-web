import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import type { ComponentDataResult, OverviewData } from "@storelah/shared/records/component-data";
import type { ItemRow, WidgetData } from "@storelah/shared/widgets/data";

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

/**
 * PATCH /api/records/:id: one entry's fields changed (a to-do ticked off from a widget, or checked off on Home's band),
 * and what the cached lists show meanwhile.
 */
export type RecordUpdate = {
  id: string;
  collectionId: string;
  /** The fields to merge into the entry (donePatch / undonePatch on Home's band, completionPatch on a widget's tick). */
  data: Record<string, unknown>;
  /** How the entry's to-do rows read once saved, shown at once in every cached widget that lists it. */
  item?: Partial<Pick<ItemRow, "done" | "doneAt">>;
};

/** A widget's data with the to-do `id` changed by `item`; the same object when it does not list it. */
function withItem(data: WidgetData, id: string, item: RecordUpdate["item"]): WidgetData {
  if ((data.kind !== "open_items" && data.kind !== "item_board") || !data.items.some((i) => i.id === id)) return data;
  return { ...data, items: data.items.map((i) => (i.id === id ? { ...i, ...item } : i)) };
}

/**
 * PATCH /api/records/:id {data}: merges fields into one entry (the server validates the whole entry again). A refused
 * change throws an ApiFailure with the validator's `errors`. With `item`, every cached Overview batch shows the to-do's
 * new state at once (the tick lands under the finger) and goes back if the server refuses; either way the entry's
 * collection and every card reading it are read again.
 */
export function useUpdateRecord() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: RecordUpdate) =>
      apiFetch<Extract<ResponseOf<"recordUpdate">, { ok: true }>>(routes.record(id), {
        method: "PATCH",
        body: JSON.stringify({ data } satisfies RequestOf<"recordUpdate">),
      }),
    onMutate: async ({ id, item }) => {
      if (!item) return { snapshot: [] as [readonly unknown[], unknown][] };
      const isData = (q: { queryKey: readonly unknown[] }) => q.queryKey[0] === "apps" && q.queryKey[2] === "data";
      await client.cancelQueries({ predicate: isData });
      const snapshot = client.getQueriesData<OverviewData>({ predicate: isData });
      for (const [key, value] of snapshot) {
        if (!value?.components) continue;
        const components: Record<string, ComponentDataResult> = {};
        for (const [cid, result] of Object.entries(value.components)) {
          const data = result.ok ? (result.data as WidgetData | null) : null;
          components[cid] =
            result.ok && data && typeof data === "object" && "kind" in data
              ? { ok: true, data: withItem(data, id, item) }
              : result;
        }
        client.setQueryData(key, { ...value, components });
      }
      return { snapshot: snapshot as [readonly unknown[], unknown][] };
    },
    onError: (_e, _vars, ctx) => {
      for (const [key, value] of ctx?.snapshot ?? []) client.setQueryData(key, value);
    },
    onSettled: (_res, _e, { collectionId }) => invalidateRecords(client, collectionId),
  });
}
