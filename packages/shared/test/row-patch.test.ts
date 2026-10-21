import assert from "node:assert/strict";
import { test } from "node:test";

import { patchRowPages } from "../src/records/row-patch";

const row = (id: string, data: Record<string, unknown>) => ({ id, seq: 1, source: "form", data });
const pages = {
  pages: [
    { rows: [row("a", { title: "A", done: false }), row("b", { title: "B", done: false })], nextCursor: "c1" },
    { rows: [row("x", { title: "X", done: false, done_at: null })], nextCursor: null },
  ],
  pageParams: [null, "c1"],
};

test("patchRowPages merges the patch into the one row, other rows and pages untouched", () => {
  const out = patchRowPages(pages, "x", { done: true, done_at: "2026-10-21T22:00:00+08:00" })!;
  assert.deepEqual(out.pages[1].rows[0].data, { title: "X", done: true, done_at: "2026-10-21T22:00:00+08:00" });
  assert.equal(out.pages[0], pages.pages[0]);
  assert.equal(out.pages[1].nextCursor, null);
  assert.deepEqual(out.pageParams, [null, "c1"]);
  // Undone: open again.
  const back = patchRowPages(out, "x", { done: false, done_at: null })!;
  assert.deepEqual(back.pages[1].rows[0].data, { title: "X", done: false, done_at: null });
  // The input is not changed.
  assert.equal(pages.pages[1].rows[0].data.done, false);
});

test("patchRowPages gives back the same object when no page holds the row, or there is no data", () => {
  assert.equal(patchRowPages(pages, "zz", { done: true }), pages);
  assert.equal(patchRowPages(undefined, "a", { done: true }), undefined);
});
