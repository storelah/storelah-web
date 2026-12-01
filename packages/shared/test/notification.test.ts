/**
 * A Notifications row (packages/shared/src/logs/notification.ts): the app's name, or "Unsaved", and one quiet status.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { noticeText, notificationOf, notificationTitle } from "../src/logs/notification";

const row = (status: string, extra: Partial<Parameters<typeof notificationOf>[0]> = {}) => ({
  status,
  appName: null,
  collectionId: null,
  ...extra,
});

test("a filed entry is its app's name and nothing else", () => {
  assert.deepEqual(notificationOf(row("saved", { appName: "Money", collectionId: "c" })), {
    app: "Money",
    state: "filed",
    status: "",
    label: "Money",
  });
  assert.deepEqual(notificationOf(row("confirmed", { appName: "Gym", collectionId: "c" })).status, "");
  // Its app since deleted: it was saved, but there is no name to show.
  assert.deepEqual(notificationOf(row("saved")), {
    app: "Unsaved",
    state: "filed",
    status: "Saved",
    label: "Unsaved, Saved",
  });
});

test("an entry waiting on the person asks where to save it, or names it when only a detail is missing", () => {
  assert.deepEqual(notificationOf(row("needs_confirmation")), {
    app: "Unsaved",
    state: "needs",
    status: "Choose where to save",
    label: "Unsaved, Choose where to save",
  });
  // Held under a table it is not sure of: still a choice, and that table's app is not named as if it were filed.
  assert.equal(
    notificationOf(row("needs_confirmation", { appName: "Money", collectionId: "c", decision: { suggestions: [] } }))
      .app,
    "Unsaved",
  );
  const missing = notificationOf(
    row("needs_confirmation", {
      appName: "Money",
      collectionId: "c",
      decision: { unfilled: "nothing_found" },
      entries: [],
    }),
  );
  assert.deepEqual(missing, { app: "Money", state: "needs", status: "Add details", label: "Money, Add details" });
  // Without its decision (a client that does not read it) it is a choice.
  assert.equal(notificationOf(row("needs_confirmation", { appName: "Money", collectionId: "c" })).status, "Choose where to save");
});

test("an entry that only asks a yes or no, before it counts twice, says Check this and names its app", () => {
  const decision = { repeatsAlready: { sourceId: "s1", name: "Salary", payday: true } };
  const held = notificationOf({ status: "needs_confirmation", appName: "Expenses", collectionId: "col-1", decision });
  assert.deepEqual(held, { app: "Expenses", state: "needs", status: "Check this", label: "Expenses, Check this" });
  // Without its table it is not this hold: where to save it comes first.
  assert.equal(notificationOf({ status: "needs_confirmation", appName: null, collectionId: null, decision }).status, "Choose where to save");
});

test("working, not saved and discarded entries say so", () => {
  assert.deepEqual(notificationOf(row("processing")), {
    app: "Unsaved",
    state: "working",
    status: "Saving…",
    label: "Unsaved, Saving…",
  });
  assert.equal(notificationOf(row("processing", { appName: "Gym", collectionId: "c" })).app, "Gym");
  assert.deepEqual(notificationOf(row("failed")), {
    app: "Unsaved",
    state: "failed",
    status: "Couldn't save",
    label: "Unsaved, Couldn't save",
  });
  // A failed entry that still has an app on its row (routed to a table before it failed, or an older row) was never
  // filed there: it does not name that app, as a discarded one does not.
  assert.deepEqual(notificationOf(row("failed", { appName: "Money", collectionId: "c" })), {
    app: "Unsaved",
    state: "failed",
    status: "Couldn't save",
    label: "Unsaved, Couldn't save",
  });
  assert.deepEqual(notificationOf(row("something new", { appName: "Money", collectionId: "c" })), {
    app: "Unsaved",
    state: "failed",
    status: "Couldn't save",
    label: "Unsaved, Couldn't save",
  });
  assert.deepEqual(notificationOf(row("discarded", { appName: "Gym", collectionId: "c" })), {
    app: "Unsaved",
    state: "discarded",
    status: "Discarded",
    label: "Unsaved, Discarded",
  });
});

test("the title is what was heard, in quotes, or what stands in for it", () => {
  assert.equal(notificationTitle({ transcript: "lunch 12", status: "saved" }), "“lunch 12”");
  assert.equal(notificationTitle({ transcript: "", status: "processing" }), "Working out what you said…");
  assert.equal(notificationTitle({ transcript: null, status: "failed" }), "Nothing heard");
});

test("a line the money engine posts reads as the prototype words it", () => {
  assert.equal(noticeText({ kind: "row_added", what: "Salary", amount: 330_000 }), "RM 3,300 Salary added");
  assert.equal(noticeText({ kind: "row_added", what: "Salary", amount: 330_050 }), "RM 3,300.50 Salary added");
  assert.equal(noticeText({ kind: "top_up_added", what: "Salary", amount: 20_000 }), "RM 200 top-up added");
  assert.equal(noticeText({ kind: "top_up_added", what: "Salary", amount: -20_000 }), "−RM 200 top-up added");
  assert.equal(noticeText({ kind: "claude_changed", what: "Rent" }), "Claude changed Rent");
  assert.equal(noticeText({ kind: "source_held", what: "Salary", reason: "table_full", table: "Money in" }), "Money in is full. Salary wasn't added.");
  assert.equal(noticeText({ kind: "source_held", what: "Salary", reason: "audit_failed" }), "Salary wasn't added. We'll try again.");
  // A kind this build doesn't know yet still reads as something.
  assert.equal(noticeText({ kind: "later_kind", what: "Salary" }), "Salary changed");
});

test("a change the mic refused reads quietly, as nothing changed: never a failure", () => {
  assert.deepEqual(notificationOf(row("failed", { decision: { editRefused: { p: 0.9 } } })), {
    app: "Unsaved",
    state: "discarded",
    status: "Nothing changed",
    label: "Unsaved, Nothing changed",
  });
  assert.equal(notificationOf(row("failed", { decision: {} })).status, "Couldn't save");
});

test("a spoken change names the app it changed; nothing changed and words that fit no app read quietly", () => {
  const changed = { recordId: "r1", name: "Chicken rice", collectionId: "c1", table: "Expenses", app: "Expenses", appSlug: "expenses", before: { amount: 12 }, after: { amount: 15 } };
  assert.deepEqual(notificationOf(row("saved", { decision: { changed: { ...changed, applied: true } } })), {
    app: "Expenses",
    state: "filed",
    status: "Changed",
    label: "Expenses, Changed",
  });
  assert.deepEqual(
    [
      notificationOf(row("failed", { decision: { changeRefused: { reason: "notFound" } } })),
      notificationOf(row("failed", { decision: { changed: { ...changed, applied: false } } })),
    ].map((l) => [l.state, l.status]),
    [
      ["discarded", "Nothing changed"],
      ["discarded", "Nothing changed"],
    ],
  );
  assert.deepEqual(notificationOf(row("failed", { decision: { noPlace: true } })), {
    app: "Unsaved",
    state: "discarded",
    status: "Fits no app",
    label: "Unsaved, Fits no app",
  });
});
