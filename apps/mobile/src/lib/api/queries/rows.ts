import { useInfiniteQuery, type InfiniteData, type QueryClient } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type TablePage = ResponseOf<"collectionRows">;
export type TableRow = TablePage["rows"][number];
type Rows = InfiniteData<TablePage, unknown>;

const firstPage = null as string | null;
/** A seeded first page counts as fresh this long (it came with the page's data); changes invalidate it sooner. */
const SEEDED_FRESH_MS = 30_000;
const nextCursor = (p: TablePage) => p.nextCursor;

/** GET /api/collections/:id/rows?cursor=: a collection's "My data" table (every field, newest first), page by page. */
export function useCollectionRows(collectionId: string) {
  return useInfiniteQuery({
    queryKey: qk.collectionRows(collectionId),
    queryFn: ({ pageParam }) => apiFetch<TablePage>(routes.collectionRows(collectionId, { cursor: pageParam })),
    initialPageParam: firstPage,
    getNextPageParam: nextCursor,
    enabled: collectionId !== "",
  });
}

/** GET /api/components/:id/rows?cursor=&f=: a table component's rows (columns and sort from its stored config) under
 *  the page filters `f`, page by page. `initial` seeds the first page (the Overview's batch already carries it), so
 *  only "Load More" asks the server. */
export function useComponentRows(componentId: string, f?: readonly string[], initial?: TablePage) {
  return useInfiniteQuery({
    queryKey: qk.componentRows(componentId, f),
    queryFn: ({ pageParam }) =>
      apiFetch<ResponseOf<"componentRows">>(routes.componentRows(componentId, { cursor: pageParam, f })),
    initialPageParam: firstPage,
    getNextPageParam: nextCursor,
    enabled: componentId !== "",
    ...(initial ? { initialData: { pages: [initial], pageParams: [firstPage] }, staleTime: SEEDED_FRESH_MS } : {}),
  });
}

/** Every loaded row in order, for a FlashList's `data`. Same reference while `data` is unchanged. */
export function flattenRows(data: Rows | undefined): TableRow[] {
  if (!data) return EMPTY;
  const cached = flat.get(data);
  if (cached) return cached;
  const rows = data.pages.flatMap((p) => p.rows);
  flat.set(data, rows);
  return rows;
}
const EMPTY: TableRow[] = [];
const flat = new WeakMap<Rows, TableRow[]>();

const isRowsKey = (key: readonly unknown[]) =>
  (key[0] === qk.collections[0] || key[0] === qk.components[0]) && key[2] === "rows";

/** Drops the rows `ids` from every cached table (a collection's and its table components'), returning what each
 *  cache held so `restoreRows` can put it back. Rows are unique by id, so other tables are untouched. */
export function hideRows(client: QueryClient, ids: readonly string[]): [readonly unknown[], Rows | undefined][] {
  const gone = new Set(ids);
  const before = client.getQueriesData<Rows>({ predicate: (q) => isRowsKey(q.queryKey) });
  for (const [key, data] of before) {
    if (!data?.pages.some((p) => p.rows.some((r) => gone.has(r.id)))) continue;
    client.setQueryData<Rows>(key, {
      ...data,
      pages: data.pages.map((p) => ({ ...p, rows: p.rows.filter((r) => !gone.has(r.id)) })),
    });
  }
  return before;
}

/** Puts back what `hideRows` returned. */
export function restoreRows(client: QueryClient, snapshot: [readonly unknown[], Rows | undefined][]): void {
  for (const [key, data] of snapshot) client.setQueryData(key, data);
}
