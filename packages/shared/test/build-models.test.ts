import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BUILD_MODELS,
  FREE_QUOTA_TOKENS,
  isBuildModel,
  modelLabel,
  modelNote,
  needsThinking,
  offeredModels,
  quotaPercent,
  quotaTone,
  tokenCount,
} from "../src/build/models";

test("every builder model is known by its id, and only those", () => {
  for (const m of BUILD_MODELS) assert.equal(isBuildModel(m.id), true);
  assert.equal(isBuildModel("qwen3-asr-flash"), false);
  assert.equal(isBuildModel(undefined), false);
  assert.equal(new Set(BUILD_MODELS.map((m) => m.id)).size, BUILD_MODELS.length);
  assert.equal(needsThinking("glm-5.3"), true);
  assert.equal(needsThinking("qwen3.8-max"), false);
});

test("a model is named by its label, or by its id when this list does not know it", () => {
  assert.equal(modelLabel("qwen3.8-max"), "Qwen3.8 Max");
  assert.equal(modelLabel("new-model"), "new-model");
});

test("the offered models keep this list's order and leave out ids it does not know", () => {
  const ids = (models: { id: string }[]) => models.map((m) => m.id);
  assert.deepEqual(ids(offeredModels(["glm-5.3", "new-model", "qwen3.8-max"])), ["qwen3.8-max", "glm-5.3"]);
  assert.deepEqual(ids(offeredModels(new Set(["kimi-k3"]))), ["kimi-k3"]);
  assert.deepEqual(offeredModels([]), []);
});

test("the quota tone turns amber below half and red below a fifth", () => {
  assert.equal(quotaTone(1), "ok");
  assert.equal(quotaTone(0.5), "ok");
  assert.equal(quotaTone(0.49), "warn");
  assert.equal(quotaTone(0.2), "warn");
  assert.equal(quotaTone(0.19), "bad");
  assert.equal(quotaTone(0), "bad");
});

test("the share left reads with one decimal, rounded down, 100% and 0% only at the ends", () => {
  assert.equal(quotaPercent(1), "100%");
  assert.equal(quotaPercent(0.99999), "99.9%");
  assert.equal(quotaPercent(0.102), "10.2%");
  assert.equal(quotaPercent(0.5), "50.0%");
  assert.equal(quotaPercent(0.0004), "0.0%");
  assert.equal(quotaPercent(0), "0%");
  assert.equal(quotaPercent(-0.1), "0%");
});

test("token counts read short", () => {
  assert.equal(tokenCount(900), "900");
  assert.equal(tokenCount(640_400), "640k");
  assert.equal(tokenCount(1_250_000), "1.25M");
  assert.equal(tokenCount(FREE_QUOTA_TOKENS), "1M");
});

test("a model's note adds slower for a thinking model and its quota when counted", () => {
  const glm = BUILD_MODELS.find((m) => m.id === "glm-5.3")!;
  const max = BUILD_MODELS.find((m) => m.id === "qwen3.8-max")!;
  assert.equal(modelNote(max, undefined), "Best all-round");
  assert.equal(modelNote(glm, undefined), "Reasons first · slower");
  assert.equal(
    modelNote(max, { id: max.id, used: 250_000, left: 0.75, exhausted: false }),
    "Best all-round · 250k of 1M used",
  );
  assert.equal(modelNote(max, { id: max.id, used: 1_000_000, left: 0, exhausted: true }), "Best all-round · used up");
});
