/**
 * A Notifications row (packages/shared/src/logs/notification.ts): the app's name, or "Unfiled", and one quiet status.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { notificationOf, notificationTitle } from "../src/logs/notification";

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
    app: "Unfiled",
    state: "filed",
    status: "Saved",
    label: "Unfiled, Saved",
  });
});

test("an entry waiting on the person asks to choose an app, or names it when only a detail is missing", () => {
  assert.deepEqual(notificationOf(row("needs_confirmation")), {
    app: "Unfiled",
    state: "needs",
    status: "Choose app",
    label: "Unfiled, Choose app",
  });
  // Held under a table it is not sure of: still a choice, and that table's app is not named as if it were filed.
  assert.equal(
    notificationOf(row("needs_confirmation", { appName: "Money", collectionId: "c", decision: { suggestions: [] } }))
      .app,
    "Unfiled",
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
  assert.equal(notificationOf(row("needs_confirmation", { appName: "Money", collectionId: "c" })).status, "Choose app");
});

test("working, not saved and discarded entries say so", () => {
  assert.deepEqual(notificationOf(row("processing")), {
    app: "Unfiled",
    state: "working",
    status: "Working on it",
    label: "Unfiled, Working on it",
  });
  assert.equal(notificationOf(row("processing", { appName: "Gym", collectionId: "c" })).app, "Gym");
  assert.deepEqual(notificationOf(row("failed")), {
    app: "Unfiled",
    state: "failed",
    status: "Not saved",
    label: "Unfiled, Not saved",
  });
  // A failed entry that still has an app on its row (routed to a table before it failed, or an older row) was never
  // filed there: it does not name that app, as a discarded one does not.
  assert.deepEqual(notificationOf(row("failed", { appName: "Money", collectionId: "c" })), {
    app: "Unfiled",
    state: "failed",
    status: "Not saved",
    label: "Unfiled, Not saved",
  });
  assert.deepEqual(notificationOf(row("something new", { appName: "Money", collectionId: "c" })), {
    app: "Unfiled",
    state: "failed",
    status: "Not saved",
    label: "Unfiled, Not saved",
  });
  assert.deepEqual(notificationOf(row("discarded", { appName: "Gym", collectionId: "c" })), {
    app: "Unfiled",
    state: "discarded",
    status: "Discarded",
    label: "Unfiled, Discarded",
  });
});

test("the title is what was heard, in quotes, or what stands in for it", () => {
  assert.equal(notificationTitle({ transcript: "lunch 12", status: "saved" }), "“lunch 12”");
  assert.equal(notificationTitle({ transcript: "", status: "processing" }), "Listening back…");
  assert.equal(notificationTitle({ transcript: null, status: "failed" }), "Nothing heard");
});
