// Adding and removing a table's columns, and editing a column's context (web SchemaEditor.tsx): one row in `fields` on
// the server, never a migration.
// Either way the app's bundle refetches (its columns, and the components a removal took with it), and so does what is
// drawn from the table: the Overview's data, every component's own queries and the collection's rows. The apps grid
// refetches too: its card shows the table's column headers. Exact, so the other apps' bundles are left alone.
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch, apiPost } from "../client";
import { qk } from "./keys";

export type NewColumn = RequestOf<"fieldAdd">;

function columnsChanged(qc: QueryClient, slug: string, collectionId: string): Promise<void> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: qk.app(slug) }),
    qc.invalidateQueries({ queryKey: qk.apps, exact: true }),
    qc.invalidateQueries({ queryKey: qk.components }),
    qc.invalidateQueries({ queryKey: qk.collection(collectionId) }),
  ]).then(() => {});
}

/** POST /api/collections/:id/fields → {ok, field}. A 400 says why in the server's words (a full table, no name). */
export function useAddColumn(slug: string, collectionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (column: NewColumn) => apiPost<ResponseOf<"fieldAdd">>(routes.fields(collectionId), column),
    onSuccess: () => columnsChanged(qc, slug, collectionId),
  });
}

/** DELETE /api/collections/:id/fields/:fieldId → {key, removedComponents, clearedRecords}. */
export function useRemoveColumn(slug: string, collectionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fieldId: string) =>
      apiFetch<ResponseOf<"fieldRemove">>(routes.field(collectionId, fieldId), { method: "DELETE" }),
    onSuccess: () => columnsChanged(qc, slug, collectionId),
  });
}

/**
 * PATCH /api/collections/:id/fields/:fieldId {description} → {ok, field}. A column's context, the line voice entries
 * fill it from; empty asks the server to write one. Only the app's bundle carries contexts, so only it refetches.
 */
export function useFieldContext(slug: string, collectionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ fieldId, description }: { fieldId: string } & RequestOf<"fieldContext">) =>
      apiFetch<ResponseOf<"fieldContext">>(routes.field(collectionId, fieldId), {
        method: "PATCH",
        body: JSON.stringify({ description }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.app(slug) }),
  });
}
