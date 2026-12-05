import {
  notifyManager,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { isExampleId } from "@/features/onboarding/script";
import { useExampleRow } from "@/features/onboarding/store";

import { ApiFailure, apiFetch } from "../client";
import { qk } from "./keys";

export type TablePage = ResponseOf<"collectionRows">;
export type TableRow = TablePage["rows"][number];
type Rows = InfiniteData<TablePage, unknown>;

const firstPage = null as string | null;
/** A seeded first page counts as fresh this long (it came with the page's data); changes invalidate it sooner. */
const SEEDED_FRESH_MS = 30_000;
const nextCursor = (p: TablePage) => p.nextCursor;

/**
 * GET /api/collections/:id/rows?cursor=&q=&order=: a collection's "My data" table (every field, newest first), page by
 * page, or the rows with `q` in the words Data shows, or with `order: "added"` newest added first (To-do's Recently
 * added). `enabled: false` holds it unread (Home reads it only once its list is pulled open).
 */
export function useCollectionRows(
  collectionId: string,
  { enabled = true, q, order }: { enabled?: boolean; q?: string; order?: "added" } = {},
) {
  return useInfiniteQuery({
    // The words and the order go after the table's key, so a change to the table's rows reaches them too.
    queryKey: [...qk.collectionRows(collectionId), ...(q ? [q] : []), ...(order ? [{ order }] : [])],
    queryFn: ({ pageParam }) =>
      apiFetch<TablePage>(routes.collectionRows(collectionId, { cursor: pageParam, q, order })),
    initialPageParam: firstPage,
    getNextPageParam: nextCursor,
    enabled: enabled && collectionId !== "",
    // A search keeps what it found on screen while the next words are read. Its first words have found nothing yet:
    // the whole table isn't shown in their place.
    placeholderData: (previous, query) => (q && query && isSearch(query.queryKey) ? previous : undefined),
  });
}

/** A collection's rows key with words after it. */
const isSearch = (key: readonly unknown[]) => key.length > qk.collectionRows("").length;

export type UpcomingPage = ResponseOf<"componentUpcoming">;

/**
 * GET /api/components/:id/upcoming?after=: an Upcoming card's open entries in its own order, 50 a page, from the start
 * (the first page repeats the card's own rows; Home drops them by id). Not started past the card's last row: that row
 * changes whenever one is checked off, and a key that followed it would throw the loaded pages away each time. Read
 * only while `enabled`: Home asks for it once its list is pulled open and the card holds more than it shows.
 */
export function useUpcomingPages(componentId: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useInfiniteQuery({
    queryKey: qk.componentUpcoming(componentId),
    queryFn: ({ pageParam }) => apiFetch<UpcomingPage>(routes.componentUpcoming(componentId, { after: pageParam })),
    initialPageParam: firstPage,
    getNextPageParam: (p: UpcomingPage) => p.nextCursor,
    enabled: enabled && componentId !== "",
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

/** Row `id` in any cached rows read of a collection (Data's pages, a search, Recently added's newest), if one holds it. */
function cachedRow(client: QueryClient, collectionId: string, id: string): TableRow | undefined {
  for (const [, data] of client.getQueriesData<Rows>({ queryKey: qk.collectionRows(collectionId) }))
    for (const page of data?.pages ?? []) {
      const row = page.rows.find((r) => r.id === id);
      if (row) return row;
    }
  return undefined;
}

/**
 * One entry of a collection: as a cached rows read of its table holds it, so an edit made anywhere shows here at once,
 * else read by its id (GET /api/records/:id), in one read however long the table. `missing` when the server has no such
 * entry in this table (deleted, or moved to another). `lookup: false` reads nothing more: a drawer that already holds
 * the row, while a move takes it out of this table's pages, has nothing to look for.
 */
export function useRecordRow(collectionId: string, id: string, { lookup = true }: { lookup?: boolean } = {}) {
  const client = useQueryClient();
  // The cache tells its listeners at once, also when another row's useQuery adds its query during a render; told then,
  // this one would re-render mid-render ("Cannot update a component while rendering a different component", round 93's
  // simulator check, two row sheets up after an Expand). So, as TanStack's own hooks do, the news comes batched, after.
  const subscribe = useCallback(
    (changed: () => void) => client.getQueryCache().subscribe(notifyManager.batchCalls(changed)),
    [client],
  );
  // The first-open tour's example row lives on the phone only (round 93): it is found there and never read.
  const example = useExampleRow(id);
  const cached = useSyncExternalStore(subscribe, () => cachedRow(client, collectionId, id)) ?? example;
  const read = useQuery({
    queryKey: qk.collectionRecord(collectionId, id),
    queryFn: () => apiFetch<ResponseOf<"recordGet">>(routes.record(id)),
    enabled: lookup && !cached && collectionId !== "" && id !== "" && !isExampleId(id),
  });
  const here = read.data?.collectionId === collectionId ? read.data.row : undefined;
  const gone = (read.error instanceof ApiFailure && read.error.status === 404) || (!!read.data && !here);
  const row = cached ?? here ?? null;
  return {
    row,
    loading: !row && !gone && !read.error,
    missing: !row && gone,
    error: row || gone ? null : read.error,
    retry: () => void read.refetch(),
  };
}
