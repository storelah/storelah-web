import assert from "node:assert/strict";
import { test } from "node:test";

import { heatLegendLabels, heatLevel, heatMix, heatThresholds } from "../src/render/heat-scale";

test("heatThresholds: empty and inactive values fall back to one floor step", () => {
  assert.deepEqual(heatThresholds(undefined, [], true), [1]);
  assert.deepEqual(heatThresholds([], [], false), [0.01], "an empty given list is ignored");
  assert.deepEqual(heatThresholds(undefined, [0, -3], false), [0.01]);
});

test("heatThresholds: whole numbers round up and never repeat", () => {
  assert.deepEqual(
    heatThresholds(undefined, [0.2, 0.4, 0.6, 0.8], true),
    [1, 2, 3, 4],
    "small counts: one shade per count",
  );
  assert.deepEqual(heatThresholds(undefined, [3.5, 7.5, 9.5, 12.5], true), [1, 8, 10, 13]);
  assert.deepEqual(heatThresholds(undefined, [0.123, 0.456, 0.789, 1.5], false), [0.01, 0.46, 0.79, 1.5]);
});

test("heatThresholds: sessions per day shade by how many, never done / not done", () => {
  // A typical Gym year: most days one session, some two, a few three. Quartiles would give [1] or [1, 2].
  const days = [...Array(40).fill(1), ...Array(12).fill(2), ...Array(4).fill(3), 5];
  const steps = heatThresholds(undefined, days, true);
  assert.deepEqual(steps, [1, 2, 3, 4]);
  assert.deepEqual(
    [0, 1, 2, 3, 4, 7].map((v) => heatLevel(v, steps)),
    [0, 1, 2, 3, 4, 4],
    "0, 1, 2, 3 and 4+ are five distinct levels",
  );
  assert.deepEqual(new Set([1, 2, 3, 4].map((l) => heatMix(l, steps.length))).size, 4, "each level its own shade");
  assert.deepEqual(
    heatThresholds(undefined, [1, 1, 1, 1], true),
    [1, 2, 3, 4],
    "the legend keeps its levels even when every day had one",
  );
  // Big counts still split at their quartiles.
  assert.deepEqual(heatThresholds(undefined, [5, 9, 12, 20, 30], true), [1, 9, 12, 20]);
});

test("heatLegendLabels: counts read 1, 2, 3, 4+; anything else from its lowest value up", () => {
  const fmt = (v: number) => String(v);
  assert.deepEqual(heatLegendLabels([1, 2, 3, 4], fmt, true), ["1", "2", "3", "4+"]);
  assert.deepEqual(heatLegendLabels([1, 3, 5, 7], fmt, true), ["1+", "3+", "5+", "7+"]);
  assert.deepEqual(heatLegendLabels([1, 2], fmt, false), ["1+", "2+"], "a sum is never exact");
  assert.deepEqual(heatLegendLabels([1], fmt, true), ["1+"]);
});

test("heatLevel and heatMix", () => {
  assert.equal(heatLevel(0, [1]), 0);
  assert.equal(heatLevel(5, []), 0, "no steps, no level");
  assert.equal(heatLevel(3, [1, 3, 5]), 2, "a value on a threshold reaches it");
  assert.equal(heatLevel(99, [1, 3, 5, 7]), 4);
  assert.equal(heatMix(1, 1), 100, "the darkest level is the full data colour");
  assert.equal(heatMix(4, 4), 100);
});

test("heatThresholds: busier tables (most days 4 to 6) keep quartile steps, so 4, 5 and 6 look different", () => {
  const days = [2, 4, 5, 5, 6, 6, 6];
  const steps = heatThresholds(undefined, days, true);
  assert.deepEqual(steps, [1, 4, 5, 6]);
  assert.deepEqual(
    days.map((v) => heatLevel(v, steps)),
    [1, 2, 3, 3, 4, 4, 4],
  );
  assert.deepEqual(
    heatLegendLabels(steps, String, true),
    ["1+", "4", "5", "6+"],
    "the legend says what each shade means",
  );
  // The Gym's exercise per day (1 to 3 sessions most days) still reads 1, 2, 3, 4+.
  const gym = heatThresholds(undefined, [1, 1, 2, 1, 3, 2, 1, 1, 4, 2], true);
  assert.deepEqual(gym, [1, 2, 3, 4]);
  assert.deepEqual(heatLegendLabels(gym, String, true), ["1", "2", "3", "4+"]);
});
