/**
 * A server-rendered first page with "Load more" pages on top (the Notifications list, an app's Recordings, a table
 * component), kept through a refresh. A refresh (router.refresh: an entry acted on, a capture finishing, the tab coming
 * back) hands the list a new first page; the pages loaded below it must not fall away with the old one, or the entry
 * just acted on vanishes and the person is left far down the page next to a fresh "Load more". They are fetched again
 * instead (pagesAgain), so they show what changed, and until then shown as they were (keptRows). The hook is
 * use-kept-pages.ts; this half has no React in it, so it can be tested on its own.
 */

/** One page as the server gives it: rows, and where the next page starts (null: none). */
export type Page<R> = { rows: R[]; nextCursor: string | null };

/** The first page's rows, then the loaded ones it does not hold already (each row once, the first page's copy first). */
export function keptRows<R extends { id: string }>(first: readonly R[], more: readonly R[]): R[] {
  const seen = new Set(first.map((r) => r.id));
  const rows = [...first];
  for (const r of more) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    rows.push(r);
  }
  return rows;
}

/**
 * The pages below a new first page, fetched again from its `from` cursor until they reach the last of the rows that
 * were loaded (`kept`), or hold as many rows as were loaded when that row is gone. Whole pages, so the cursor returned
 * carries on right after them; whatever lies past it (rows pushed down by new arrivals) comes with the next Load more.
 */
export async function pagesAgain<R extends { id: string }>(
  from: string | null,
  kept: readonly R[],
  fetchPage: (cursor: string) => Promise<Page<R>>,
): Promise<{ more: R[]; cursor: string | null }> {
  const last = kept.at(-1)?.id;
  const more: R[] = [];
  let cursor = from;
  while (cursor && more.length < kept.length && !more.some((r) => r.id === last)) {
    const page = await fetchPage(cursor);
    more.push(...page.rows);
    cursor = page.nextCursor;
  }
  return { more, cursor };
}
