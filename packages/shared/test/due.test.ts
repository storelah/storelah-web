import assert from "node:assert/strict";
import { test } from "node:test";

import { appNow, dueBadge } from "../src/render/due";

const NOW = "2026-10-16T10:00";
const at = (date: string, time: string | null = null) => ({ date, time });

test("dueBadge: more than a day left is whole days, grey", () => {
  assert.deepEqual(dueBadge(NOW, at("2026-10-23", "10:00")), {
    label: "7d left",
    tone: "later",
    a11y: "Due in 7 days",
  });
  // 7.6 days rounds down.
  assert.equal(dueBadge(NOW, at("2026-10-23", "23:00"))?.label, "7d left");
  // 25 h left is a day.
  assert.deepEqual(dueBadge(NOW, at("2026-10-17", "11:00")), { label: "1d left", tone: "later", a11y: "Due in 1 day" });
});

test("dueBadge: under a day left is hours, under an hour minutes, amber", () => {
  assert.deepEqual(dueBadge(NOW, at("2026-10-16", "15:00")), {
    label: "5h left",
    tone: "soon",
    a11y: "Due in 5 hours",
  });
  assert.deepEqual(dueBadge(NOW, at("2026-10-16", "10:40")), {
    label: "40m left",
    tone: "soon",
    a11y: "Due in 40 minutes",
  });
  assert.equal(dueBadge(NOW, at("2026-10-17", "09:59"))?.label, "23h left");
});

test("dueBadge: the due moment itself is due now, red", () => {
  assert.deepEqual(dueBadge(NOW, at("2026-10-16", "10:00")), { label: "0m ago", tone: "late", a11y: "Due now" });
});

test("dueBadge: past due is how long ago, red", () => {
  assert.deepEqual(dueBadge(NOW, at("2026-10-16", "07:00")), {
    label: "3h ago",
    tone: "late",
    a11y: "Overdue by 3 hours",
  });
  assert.deepEqual(dueBadge(NOW, at("2026-10-16", "09:59")), {
    label: "1m ago",
    tone: "late",
    a11y: "Overdue by 1 minute",
  });
  assert.deepEqual(dueBadge(NOW, at("2026-10-09", "09:00")), {
    label: "7d ago",
    tone: "late",
    a11y: "Overdue by 7 days",
  });
});

test("dueBadge: a date-only due is Today in amber on the day, days ago after it, days left before it", () => {
  assert.deepEqual(dueBadge(NOW, at("2026-10-16")), { label: "Today", tone: "soon", a11y: "Due today" });
  assert.deepEqual(dueBadge("2026-10-16T23:59", at("2026-10-16")), { label: "Today", tone: "soon", a11y: "Due today" });
  assert.deepEqual(dueBadge(NOW, at("2026-10-15")), { label: "1d ago", tone: "late", a11y: "Overdue by 1 day" });
  assert.deepEqual(dueBadge("2026-10-16T00:01", at("2026-10-18")), {
    label: "2d left",
    tone: "later",
    a11y: "Due in 2 days",
  });
});

test("dueBadge: no due date, or done, has no badge", () => {
  assert.equal(dueBadge(NOW, null), null);
  assert.equal(dueBadge(NOW, at("")), null);
  assert.equal(dueBadge(NOW, { date: null, time: null }), null);
  assert.equal(dueBadge(NOW, at("2026-10-09", "09:00"), { done: true }), null);
});

test("appNow: the app zone's wall clock to the minute", () => {
  assert.equal(appNow(new Date("2026-10-16T02:00:30Z")), "2026-10-16T10:00");
  assert.equal(appNow(new Date("2026-10-15T16:30:00Z")), "2026-10-16T00:30");
});
