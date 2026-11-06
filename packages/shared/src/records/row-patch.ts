// A change to one entry shown at once in a cached table's pages (GET /api/collections/:id/rows, infinite pages of
// TablePage) and in the reads of a cached `blocks` card (a To-do week's days): the patch's fields merged into that row's
// data, every other row and page left as they are. The phone's useUpdateRecord applies it to every cache that shows the
// entry before the PATCH lands, and puts it back if the server refuses. Pure: no React, no network.
import type { BlockReadResult, BlockRow, TableRow } from "./component-data";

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

/** A `blocks` card's data, a batch's with its pages or one page's alone: what its reads sent. */
export type BlockReads = {
  reads?: Record<string, BlockReadResult>;
  pages?: Record<string, { reads?: Record<string, BlockReadResult> }>;
};

/** Every row a read sends: a rows read's, a days read's day by day. */
function readRows(read: BlockReadResult): BlockRow[] {
  if (read.kind === "rows") return read.rows;
  if (read.kind === "days") return read.days.flatMap((d) => d.rows);
  return [];
}

/** `reads` with row `id` patched wherever it is listed; the same object when no read lists it. */
function patchReads(
  reads: Record<string, BlockReadResult>,
  id: string,
  patch: Record<string, unknown>,
): Record<string, BlockReadResult> {
  const holds = (rows: BlockRow[]) => rows.some((r) => r.id === id);
  const merged = (rows: BlockRow[]) => rows.map((r) => (r.id === id ? { ...r, data: { ...r.data, ...patch } } : r));
  if (!Object.values(reads).some((read) => holds(readRows(read)))) return reads;
  return Object.fromEntries(
    Object.entries(reads).map(([name, read]) => {
      if (read.kind === "rows" && holds(read.rows)) return [name, { ...read, rows: merged(read.rows) }];
      if (read.kind === "days" && holds(readRows(read)))
        return [name, { ...read, days: read.days.map((d) => (holds(d.rows) ? { ...d, rows: merged(d.rows) } : d)) }];
      return [name, read];
    }),
  );
}

/**
 * `data` with row `id`'s data merged with `patch` in every rows and days read that lists it, its pages' too; the same
 * object when none does (or there is no data). A to-do ticked on the week shows done there before the PATCH lands.
 */
export function patchBlockRows<D extends BlockReads>(
  data: D | undefined,
  id: string,
  patch: Record<string, unknown>,
): D | undefined {
  if (!data) return data;
  const reads = data.reads ? patchReads(data.reads, id, patch) : data.reads;
  let pages = data.pages;
  for (const [key, page] of Object.entries(data.pages ?? {})) {
    const next = page.reads ? patchReads(page.reads, id, patch) : page.reads;
    if (next !== page.reads) pages = { ...pages, [key]: { ...page, reads: next } };
  }
  return reads === data.reads && pages === data.pages ? data : { ...data, reads, pages };
}

/** What row `id` held in a `blocks` card's reads for each of `keys` (null where it had none); undefined when none lists it. */
export function blockRowFields(
  data: BlockReads | undefined,
  id: string,
  keys: readonly string[],
): Record<string, unknown> | undefined {
  const all = [data?.reads, ...Object.values(data?.pages ?? {}).map((p) => p.reads)];
  for (const reads of all) {
    for (const read of Object.values(reads ?? {})) {
      const row = readRows(read).find((r) => r.id === id);
      if (row) return Object.fromEntries(keys.map((k) => [k, k in row.data ? row.data[k] : null]));
    }
  }
  return undefined;
}
