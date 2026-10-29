import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import type { ComponentDataResult, OverviewData } from "@storelah/shared/records/component-data";
import { patchRowPages, rowFields, type RowPages } from "@storelah/shared/records/row-patch";
import type { ItemRow, WidgetData } from "@storelah/shared/widgets/data";
import { itemState, restoreItem, withItem } from "@storelah/shared/widgets/derive";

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
  /** The fields to merge into the entry (records/mark-done.ts donePatch or undonePatch, by the table's done rule). */
  data: Record<string, unknown>;
  /** How the entry's to-do rows read once saved, shown at once in every cached widget that lists it. */
  item?: Partial<Pick<ItemRow, "done" | "doneAt">>;
  /** "tick": a done or status quick-set from a card or row, not a correction of what a capture saved. */
  intent?: "tick";
};

/** What one record change put aside to take itself back: that row's previous fields, per cache that showed it. */
type UpdateUndo = {
  rows: [readonly unknown[], Record<string, unknown>][];
  items: [readonly unknown[], string, Pick<ItemRow, "done" | "doneAt" | "ticked">][];
};

const UPDATE_RECORD = ["records", "update"] as const;

/**
 * Record changes on their way, per query client and collection: counted up as each starts (first thing in onMutate,
 * before anything there can throw; onSettled runs even when it does) and down as each settles, so the collection is
 * read again exactly once, when the last one settles, even when several settle in the same task.
 */
const inFlight = new WeakMap<QueryClient, Map<string, number>>();

function countUp(client: QueryClient, collectionId: string): void {
  const counts = inFlight.get(client) ?? new Map<string, number>();
  inFlight.set(client, counts);
  counts.set(collectionId, (counts.get(collectionId) ?? 0) + 1);
}

/** Counts one change down; true when it was the last on its way to that collection. */
function countDown(client: QueryClient, collectionId: string): boolean {
  const counts = inFlight.get(client);
  const left = Math.max(0, (counts?.get(collectionId) ?? 0) - 1);
  if (left === 0) counts?.delete(collectionId);
  else counts?.set(collectionId, left);
  return left === 0;
}

/**
 * PATCH /api/records/:id {data}: merges fields into one entry (the server validates the whole entry again). A refused
 * change throws an ApiFailure with the validator's `errors`. The change shows at once and goes back if the server
 * refuses: in every cached table of the entry's collection (its rows' pages, patchRowPages: Home's raised band and My
 * data read them, so a to-do checked off with the band down is already done in the pages it shows when raised) and,
 * with `item`, in every cached Overview batch (the tick lands under the finger). A refusal puts back that row alone
 * (rowFields, itemState), so another change made meanwhile stays. The entry's collection and every card reading it
 * are read again once the last change to that collection still on its way has settled, so an earlier one's read can't
 * take back a later one's tick before the server has it.
 */
export function useUpdateRecord() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: UPDATE_RECORD,
    mutationFn: ({ id, data, intent }: RecordUpdate) =>
      apiFetch<Extract<ResponseOf<"recordUpdate">, { ok: true }>>(routes.record(id), {
        method: "PATCH",
        body: JSON.stringify({ data, intent } satisfies RequestOf<"recordUpdate">),
      }),
    onMutate: async ({ id, collectionId, data, item }): Promise<UpdateUndo> => {
      countUp(client, collectionId);
      const undo: UpdateUndo = { rows: [], items: [] };
      const rowsKey = qk.collectionRows(collectionId);
      await client.cancelQueries({ queryKey: rowsKey });
      for (const [key, value] of client.getQueriesData<RowPages>({ queryKey: rowsKey })) {
        const before = rowFields(value, id, Object.keys(data));
        if (!before) continue;
        undo.rows.push([key, before]);
        client.setQueryData(key, patchRowPages(value, id, data));
      }
      if (!item) return undo;
      const isData = (q: { queryKey: readonly unknown[] }) => q.queryKey[0] === "apps" && q.queryKey[2] === "data";
      await client.cancelQueries({ predicate: isData });
      for (const [key, value] of client.getQueriesData<OverviewData>({ predicate: isData })) {
        if (!value?.components) continue;
        let changed = false;
        const components: Record<string, ComponentDataResult> = {};
        for (const [cid, result] of Object.entries(value.components)) {
          const wd = widgetDataOf(result);
          const before = wd ? itemState(wd, id) : undefined;
          if (!wd || !before) {
            components[cid] = result;
            continue;
          }
          undo.items.push([key, cid, before]);
          components[cid] = { ok: true, data: withItem(wd, id, item) };
          changed = true;
        }
        if (changed) client.setQueryData(key, { ...value, components });
      }
      return undo;
    },
    onError: (_e, { id }, undo) => {
      for (const [key, before] of undo?.rows ?? []) client.setQueryData<RowPages>(key, (v) => patchRowPages(v, id, before));
      for (const [key, cid, before] of undo?.items ?? [])
        client.setQueryData<OverviewData>(key, (v) => {
          const result = v?.components?.[cid];
          const wd = result ? widgetDataOf(result) : null;
          if (!v || !wd) return v;
          return { ...v, components: { ...v.components, [cid]: { ok: true, data: restoreItem(wd, id, before) } } };
        });
    },
    onSettled: (_res, _e, { collectionId }) =>
      countDown(client, collectionId) ? invalidateRecords(client, collectionId) : undefined,
  });
}

/** A component's widget data in an Overview batch, or null for any other result. */
function widgetDataOf(result: ComponentDataResult): WidgetData | null {
  const data = result.ok ? (result.data as WidgetData | null) : null;
  return data && typeof data === "object" && "kind" in data ? data : null;
}
