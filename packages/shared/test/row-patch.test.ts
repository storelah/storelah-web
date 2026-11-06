import assert from "node:assert/strict";
import { test } from "node:test";

import { blockRowFields, patchBlockRows, patchRowPages, rowFields } from "../src/records/row-patch";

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

test("rowFields: what one row held for the patched keys, null where it had none; restoring it touches that row alone", () => {
  const ticked = patchRowPages(pages, "x", { done: true, done_at: "t1", extra: 1 })!;
  const other = patchRowPages(ticked, "a", { done: true })!;
  assert.deepEqual(rowFields(pages, "x", ["done", "done_at", "extra"]), { done: false, done_at: null, extra: null });
  const back = patchRowPages(other, "x", rowFields(pages, "x", ["done", "done_at", "extra"])!)!;
  assert.deepEqual(back.pages[1].rows[0].data, { title: "X", done: false, done_at: null, extra: null });
  // The change to "a" made since stays.
  assert.equal(back.pages[0].rows[0].data.done, true);
  assert.equal(rowFields(pages, "zz", ["done"]), undefined);
  assert.equal(rowFields(undefined, "x", ["done"]), undefined);
});

// A To-do week's batch: the reads of the page on show and the pages beside it, each list's to-dos by day.
const todo = (id: string, done: boolean) => ({ id, data: { what: id, done } });
const week = {
  now: {},
  reads: { workLeft: { kind: "value" as const, value: 2 } },
  pages: {
    "2026-11-09": {
      page: { key: "2026-11-09" },
      reads: {
        work: {
          kind: "days" as const,
          days: [{ day: "2026-11-15", count: 2, rows: [todo("w1", false), todo("w2", false)] }],
        },
        personal: { kind: "days" as const, days: [{ day: "2026-11-15", count: 1, rows: [todo("p1", false)] }] },
      },
    },
    "2026-11-16": {
      page: { key: "2026-11-16" },
      reads: { work: { kind: "rows" as const, rows: [todo("w9", false)] } },
    },
  },
};

test("patchBlockRows ticks a to-do wherever a card's reads list it, and leaves every other read and page as it was", () => {
  const out = patchBlockRows(week, "w2", { done: true })!;
  const page = out.pages["2026-11-09"].reads;
  assert.ok(page.work.kind === "days" && page.personal.kind === "days");
  assert.deepEqual(
    page.work.days[0].rows.map((r) => r.data.done),
    [false, true],
  );
  assert.equal(page.personal, week.pages["2026-11-09"].reads.personal);
  assert.equal(out.pages["2026-11-16"], week.pages["2026-11-16"]);
  assert.equal(out.reads, week.reads);
  // A rows read too.
  const later = patchBlockRows(week, "w9", { done: true })!.pages["2026-11-16"].reads.work;
  assert.ok(later.kind === "rows" && later.rows[0].data.done === true);
  // The input is not changed, and a row no read lists changes nothing.
  assert.equal(week.pages["2026-11-09"].reads.work.days[0].rows[1].data.done, false);
  assert.equal(patchBlockRows(week, "zz", { done: true }), week);
  assert.equal(patchBlockRows(undefined, "w1", { done: true }), undefined);
});

test("blockRowFields: what a card's reads held of a row, to put back when the server refuses", () => {
  assert.deepEqual(blockRowFields(week, "p1", ["done", "done_at"]), { done: false, done_at: null });
  const ticked = patchBlockRows(week, "p1", { done: true })!;
  const back = patchBlockRows(ticked, "p1", blockRowFields(week, "p1", ["done"])!)!.pages["2026-11-09"].reads.personal;
  assert.ok(back.kind === "days" && back.days[0].rows[0].data.done === false);
  assert.equal(blockRowFields(week, "zz", ["done"]), undefined);
});
