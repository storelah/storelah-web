// A change to one entry shown at once in a cached table's pages (GET /api/collections/:id/rows, infinite pages of
// TablePage): the patch's fields merged into that row's data, every other row and page left as they are. The phone's
// useUpdateRecord applies it to every cached rows query of the entry's collection before the PATCH lands, and puts the
// pages back if the server refuses. Pure: no React, no network.
import type { TableRow } from "./component-data";

/** Infinite-query data whose pages hold table rows (the rest of each page and `pageParams` pass through). */
export type RowPages<P extends { rows: TableRow[] } = { rows: TableRow[] }> = { pages: P[]; pageParams: unknown[] };

/** `data` with row `id`'s data merged with `patch`; the same object when no page holds it (or there is no data). */
export function patchRowPages<D extends RowPages<{ rows: TableRow[] }>>(
  data: D | undefined,
  id: string,
  patch: Record<string, unknown>,
): D | undefined {
  if (!data?.pages.some((p) => p.rows.some((r) => r.id === id))) return data;
  return {
    ...data,
    pages: data.pages.map((p) =>
      p.rows.some((r) => r.id === id)
        ? { ...p, rows: p.rows.map((r) => (r.id === id ? { ...r, data: { ...r.data, ...patch } } : r)) }
        : p,
    ),
  };
}

/**
 * What row `id` held, in the first page that has it, for each of `keys` (null where it had none): what a refused
 * change puts back on that row alone (patchRowPages with these), leaving any other change made since in place.
 * Undefined when no page holds the row.
 */
export function rowFields(
  data: RowPages | undefined,
  id: string,
  keys: readonly string[],
): Record<string, unknown> | undefined {
  for (const p of data?.pages ?? []) {
    const row = p.rows.find((r) => r.id === id);
    if (row) return Object.fromEntries(keys.map((k) => [k, k in row.data ? row.data[k] : null]));
  }
  return undefined;
}
