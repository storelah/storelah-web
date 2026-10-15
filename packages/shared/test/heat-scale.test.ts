import assert from "node:assert/strict";
import { test } from "node:test";

import { heatLevel, heatMix, heatThresholds } from "../src/render/heat-scale";

test("heatThresholds: empty and inactive values fall back to one floor step", () => {
  assert.deepEqual(heatThresholds(undefined, [], true), [1]);
  assert.deepEqual(heatThresholds([], [], false), [0.01], "an empty given list is ignored");
  assert.deepEqual(heatThresholds(undefined, [0, -3], false), [0.01]);
});

test("heatThresholds: whole numbers round up and never repeat", () => {
  assert.deepEqual(heatThresholds(undefined, [0.2, 0.4, 0.6, 0.8], true), [1]);
  assert.deepEqual(heatThresholds(undefined, [1.5, 2.5, 3.5, 4.5], true), [1, 3, 4, 5]);
  assert.deepEqual(heatThresholds(undefined, [0.123, 0.456, 0.789, 1.5], false), [0.01, 0.46, 0.79, 1.5]);
});

test("heatLevel and heatMix", () => {
  assert.equal(heatLevel(0, [1]), 0);
  assert.equal(heatLevel(5, []), 0, "no steps, no level");
  assert.equal(heatLevel(3, [1, 3, 5]), 2, "a value on a threshold reaches it");
  assert.equal(heatLevel(99, [1, 3, 5, 7]), 4);
  assert.equal(heatMix(1, 1), 100, "the darkest level is the full data colour");
  assert.equal(heatMix(4, 4), 100);
});
