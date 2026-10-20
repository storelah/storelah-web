"use client";

import { useEffect, useRef, useState } from "react";
import { keptRows, pagesAgain, type Page } from "./kept-pages";

type Loaded<R> = { base: Page<R>; more: R[]; cursor: string | null };

/**
 * A server-rendered first page (`initial`) with "Load more" on top, whose loaded pages survive a refresh (kept-pages.ts):
 * when a new `initial` arrives they are fetched again from its cursor, and shown as they were meanwhile (`refreshing`).
 * `fetchPage` gets the next page after a cursor and throws an Error whose message is shown under the list.
 */
export function useKeptPages<R extends { id: string }>(initial: Page<R>, fetchPage: (cursor: string) => Promise<Page<R>>) {
  const [loaded, setLoaded] = useState<Loaded<R>>({ base: initial, more: [], cursor: initial.nextCursor });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fetchRef = useRef(fetchPage);
  useEffect(() => {
    fetchRef.current = fetchPage;
  });
  // Nothing loaded below the first page: it is all there is, whichever one it is.
  const kept = loaded.more.length > 0;
  const refreshing = kept && loaded.base !== initial;
  const cursor = kept ? loaded.cursor : initial.nextCursor;

  useEffect(() => {
    if (!refreshing) return;
    let live = true;
    pagesAgain(initial.nextCursor, loaded.more, (c) => fetchRef.current(c))
      .then((next) => live && setLoaded({ base: initial, ...next }))
      // Not fetched again: they stay as they were until the next refresh.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [refreshing, initial, loaded.more]);

  async function loadMore() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const page = await fetchRef.current(cursor);
      setLoaded((l) => ({ base: l.more.length > 0 ? l.base : initial, more: [...l.more, ...page.rows], cursor: page.nextCursor }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return { rows: keptRows(initial.rows, loaded.more), cursor, busy, error, loadMore, refreshing };
}
