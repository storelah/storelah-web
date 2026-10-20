/**
 * Pages loaded with "Load more" survive a refresh (src/lib/kept-pages.ts, used by the Notifications list, an app's
 * Recordings and a table component): acting on an entry 60 rows down (Discard, pick an app) refreshes the page, which
 * hands in a new first page; the loaded rows used to be dropped with the old one, so that entry vanished.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { keptRows, pagesAgain, type Page } from "@/lib/kept-pages";

type Row = { id: string; status: string };
const row = (n: number, status = "saved"): Row => ({ id: `r${n}`, status });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => row(from + i));

/** A server holding `all` (newest first), 50 to a page, its cursor the index of the next row. */
function server(all: Row[], size = 50) {
  const calls: string[] = [];
  const fetchPage = async (cursor: string): Promise<Page<Row>> => {
    calls.push(cursor);
    const at = Number(cursor);
    const rows = all.slice(at, at + size);
    return { rows, nextCursor: at + size < all.length ? String(at + size) : null };
  };
  return { fetchPage, calls };
}

test("kept pages: the loaded rows are fetched again after a refresh, with what changed on them", async () => {
  const loaded = range(51, 71);
  // r60 (a held entry) was discarded; the refresh's first page is r1..r50 again.
  const all = range(1, 71).map((r) => (r.id === "r60" ? { ...r, status: "discarded" } : r));
  const { fetchPage, calls } = server(all);
  const { more, cursor } = await pagesAgain("50", loaded, fetchPage);
  assert.deepEqual(calls, ["50"]);
  assert.deepEqual(more.map((r) => r.id), loaded.map((r) => r.id));
  assert.equal(more.find((r) => r.id === "r60")?.status, "discarded");
  assert.equal(cursor, null);
});

test("kept pages: a row that arrived on top pushes the first page's last row down, and it is not lost", async () => {
  const loaded = range(51, 71);
  const all = [row(0), ...range(1, 120)];
  const { fetchPage } = server(all);
  // The new first page is r0..r49: r50 is now the first row after it.
  const { more, cursor } = await pagesAgain("50", loaded, fetchPage);
  const rows = keptRows(all.slice(0, 50), more);
  assert.deepEqual(rows.slice(0, 73).map((r) => r.id), [row(0), ...range(1, 72)].map((r) => r.id));
  // Each row once, and Load more carries on after the last one fetched.
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  assert.equal(cursor, "100");
});

test("kept pages: several loaded pages come back whole; a deleted last row does not fetch everything", async () => {
  const { fetchPage, calls } = server(range(1, 400));
  const twoPages = await pagesAgain("50", range(51, 150), fetchPage);
  assert.equal(twoPages.more.length, 100);
  assert.deepEqual(calls, ["50", "100"]);
  // r999 is gone: stops once as many rows as were loaded are back.
  calls.length = 0;
  const gone = await pagesAgain("50", [...range(51, 70), row(999)], fetchPage);
  assert.equal(gone.more.length, 50);
  assert.deepEqual(calls, ["50"]);
  assert.equal(gone.cursor, "100");
});

test("kept pages: shown as they were until fetched again, each row once and the first page's copy first", () => {
  const first = [row(1), row(2, "discarded")];
  const rows = keptRows(first, [row(2, "needs_confirmation"), row(3), row(3)]);
  assert.deepEqual(rows, [row(1), row(2, "discarded"), row(3)]);
  // Nothing past the first page, or no cursor: nothing to fetch.
  return pagesAgain(null, [row(3)], () => Promise.reject(new Error("not called"))).then((r) => assert.deepEqual(r, { more: [], cursor: null }));
});
