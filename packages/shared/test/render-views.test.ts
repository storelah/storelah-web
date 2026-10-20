import assert from "node:assert/strict";
import { test } from "node:test";

import { type FilterCollection, pageFilterParams, parsePageFilters } from "../src/records/filters";
import { chartHint } from "../src/render/chart";
import { chipFilterParams, chipItems, chipOn, toggleChip } from "../src/render/filter-chips";
import { funnelBandColor, funnelConversion, funnelShare, funnelTint } from "../src/render/funnel";
import { LEADERBOARD_PERIOD, leaderLabel, leaderRatios } from "../src/render/leaderboard";
import { streakBest, streakChip, streakDayName, streakDays, streakRule, streakUnit } from "../src/render/streak";

const choices = [
  { value: "food", label: "Food" },
  { value: "rent", label: "Rent" },
  { value: "fun", label: "Fun" },
];
const cols: FilterCollection[] = [
  {
    id: "c1",
    key: "expenses",
    fields: [
      { key: "category", type: "select", options: { choices } },
      { key: "paid", type: "boolean", options: {} },
    ],
  },
];

test("a chip tap adds or removes its value; All clears; every choice picked is All", () => {
  assert.deepEqual(toggleChip([], "food", 3), ["food"]);
  assert.deepEqual(toggleChip(["food"], "rent", 3), ["food", "rent"]);
  assert.deepEqual(toggleChip(["food", "rent"], "food", 3), ["rent"]);
  assert.deepEqual(toggleChip(["food", "rent"], "fun", 3), []);
  assert.deepEqual(toggleChip(["food"], "", 3), []);
  assert.equal(chipOn([], ""), true);
  assert.equal(chipOn(["food"], ""), false);
  assert.equal(chipOn(["food"], "food"), true);
});

test("chip items lead with All and its total; a choice with no entries counts 0", () => {
  assert.deepEqual(chipItems(choices, { food: 3, rent: 2 }), [
    { value: "", label: "All", n: 5 },
    { value: "food", label: "Food", n: 3 },
    { value: "rent", label: "Rent", n: 2 },
    { value: "fun", label: "Fun", n: 0 },
  ]);
  assert.deepEqual(
    chipItems(choices).map((c) => c.n),
    [undefined, undefined, undefined, undefined],
  );
});

test("chip params keep other filters, drop this field's in both forms, and round-trip through the parser", () => {
  const f = ["expenses.paid:true", "category:rent", "expenses.category:food", "other.kind:x"];
  const next = chipFilterParams(f, "expenses", "category", ["fun", "rent"]);
  assert.deepEqual(next, ["expenses.paid:true", "other.kind:x", "expenses.category:fun", "expenses.category:rent"]);
  const parsed = parsePageFilters(next, cols);
  assert.deepEqual(parsed.find((x) => x.field === "category")?.values, ["fun", "rent"]);
  assert.deepEqual(parsePageFilters(pageFilterParams(parsed), cols), parsed);
  assert.deepEqual(chipFilterParams(f, "expenses", "category", []), ["expenses.paid:true", "other.kind:x"]);
});

test("streak wording, rule and chip", () => {
  assert.equal(streakDayName("2026-10-05"), "5 Oct");
  assert.equal(streakDays(1), "day");
  assert.equal(streakDays(0), "days");
  // The label names a counted day: the count goes on its "day", never "7 days of day" or "0 days of day at 2 L".
  assert.equal(streakUnit(7), "days");
  assert.equal(streakUnit(1, " "), "day");
  assert.equal(streakUnit(7, "day"), "days");
  assert.equal(streakUnit(0, "day at 2 L"), "days at 2 L");
  assert.equal(streakUnit(0, "Days at 2 L"), "days at 2 L");
  assert.equal(streakUnit(1, "day at 2 L"), "day at 2 L");
  assert.equal(streakUnit(8, "workout day"), "workout days");
  assert.equal(streakUnit(7, "active day"), "active days");
  assert.equal(streakUnit(3, "day of journaling"), "days of journaling");
  assert.equal(streakUnit(10, "workout"), "workout days");
  assert.equal(streakUnit(1, "workout"), "workout day");
  assert.equal(streakUnit(2, "Sunday run"), "Sunday run days");
  assert.equal(streakBest({ best: 0 }), "No streak yet: start today");
  assert.equal(streakBest({ best: 1 }), "Best 1 day");
  assert.equal(streakRule({}, undefined), null);
  assert.equal(
    streakRule({ field: "ml", min: 2000 }, { type: "number", options: { unit: "ml" } }),
    "2000 ml or more a day",
  );
  assert.deepEqual(streakChip({ current: 3, lastDay: "2026-10-16" }, "2026-10-16"), { tone: "ok", text: "Done today" });
  assert.deepEqual(streakChip({ current: 3, lastDay: "2026-10-15" }, "2026-10-16"), {
    tone: "warn",
    text: "Log today",
  });
  assert.equal(streakChip({ current: 0, lastDay: "2026-10-01" }, "2026-10-16"), null);
});

test("leaderboard labels, period and bars against the leader", () => {
  assert.equal(leaderLabel("(none)"), "Not set");
  assert.equal(leaderLabel("Rent"), "Rent");
  assert.equal(LEADERBOARD_PERIOD.all, "All time");
  assert.deepEqual(leaderRatios([{ value: 10 }, { value: 5 }, { value: 0 }]), [1, 0.5, 0]);
  assert.deepEqual(leaderRatios([{ value: 0 }]), [0]);
  assert.deepEqual(leaderRatios([]), []);
});

test("chart hint: the aggregate, its field, the bucket and the split", () => {
  assert.equal(chartHint({ collection: "b", kind: "line", x: { field: "d", bucket: "week" }, y: { aggregate: "count" } }, false), "count by d (week)");
  assert.equal(
    chartHint({ collection: "b", kind: "bar", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" }, series: "paid" }, true),
    "sum of amount by category and paid",
  );
});

test("funnel bands fade one colour, shares read against the first stage, the hint names the last", () => {
  assert.equal(funnelTint("#2563eb", 1), "#2563eb");
  assert.equal(funnelTint("#000000", 0.5), "#808080");
  assert.equal(funnelTint("rgb(1,2,3)", 0.5), "rgb(1,2,3)");
  assert.deepEqual([0, 1, 2].map((i) => funnelBandColor(i, 3, "#2563eb", false)), ["#2563eb", funnelTint("#2563eb", 0.7), funnelTint("#2563eb", 0.4)]);
  assert.equal(funnelBandColor(0, 1, "#2563eb", true), "rgba(255,255,255,0.95)");
  assert.equal(funnelShare(5, 10), "50%");
  assert.equal(funnelShare(5, 0), "–");
  assert.equal(funnelConversion([{ label: "Lead", value: 10 }, { label: "Won", value: 4 }]), "40% reach Won");
  assert.equal(funnelConversion([{ label: "Lead", value: 10 }]), undefined);
  assert.equal(funnelConversion([{ label: "Lead", value: 0 }, { label: "Won", value: 0 }]), undefined);
});
