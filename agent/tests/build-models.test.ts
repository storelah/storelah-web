/** The app builder's model toggle (src/lib/ai/build-models.ts): filtering, the fallback rules, the cache. No database. */
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultBuildModel,
  enabledBuildModels,
  invalidateBuildModels,
  orderEnabled,
  resolveBuildModel,
  setBuildModelsLoader,
} from "@/lib/ai/build-models";
import { BUILD_MODELS } from "@/lib/ai/models";

afterEach(() => setBuildModelsLoader(null));

test("enabled ids keep BUILD_MODELS order and drop ids the builder does not know", () => {
  assert.deepEqual(orderEnabled(["kimi-k3", "qwen3-asr-flash", "qwen3.8-max", "gone-model", "glm-5.2"]), ["qwen3.8-max", "glm-5.2", "kimi-k3"]);
  assert.deepEqual(orderEnabled([]), []);
  assert.deepEqual(orderEnabled(BUILD_MODELS.map((m) => m.id).reverse()), BUILD_MODELS.map((m) => m.id));
});

test("the default is the env model when it is on, else the first one on, else none", () => {
  assert.equal(defaultBuildModel(["qwen3.7-max", "qwen3.8-max"], "qwen3.8-max"), "qwen3.8-max");
  assert.equal(defaultBuildModel(["qwen3.7-max", "kimi-k3"], "qwen3.8-max"), "qwen3.7-max");
  assert.equal(defaultBuildModel(["kimi-k3"], "some-custom-model"), "kimi-k3");
  assert.equal(defaultBuildModel([], "qwen3.8-max"), undefined);
});

test("a request without a model builds on the default", () => {
  for (const requested of [undefined, null, ""]) {
    assert.deepEqual(resolveBuildModel(requested, ["qwen3.7-max", "glm-5.2"], "qwen3.8-max"), { ok: true, model: "qwen3.7-max" });
  }
});

test("a model that is on is used as asked", () => {
  assert.deepEqual(resolveBuildModel("glm-5.2", ["qwen3.7-max", "glm-5.2"], "qwen3.8-max"), { ok: true, model: "glm-5.2" });
});

test("a model that is off, unknown or not a string is refused with a message naming it", () => {
  const off = resolveBuildModel("kimi-k3", ["qwen3.8-max"], "qwen3.8-max");
  assert.equal(off.ok, false);
  assert.match(!off.ok ? off.error : "", /Kimi K3 is not available/);
  const unknown = resolveBuildModel("gpt-x", ["qwen3.8-max"], "qwen3.8-max");
  assert.match(!unknown.ok ? unknown.error : "", /gpt-x is not available/);
  assert.equal(resolveBuildModel(42, ["qwen3.8-max"], "qwen3.8-max").ok, false);
});

test("with nothing on, the builder runs on the env defaults and refuses a named model", () => {
  assert.deepEqual(resolveBuildModel(undefined, [], "qwen3.8-max"), { ok: true, model: undefined });
  assert.equal(resolveBuildModel("qwen3.8-max", [], "qwen3.8-max").ok, false);
});

test("the enabled list is cached until invalidated", async () => {
  let reads = 0;
  let stored = ["qwen3.8-max", "kimi-k3"];
  setBuildModelsLoader(async () => (reads++, stored));
  assert.deepEqual(await enabledBuildModels(), ["qwen3.8-max", "kimi-k3"]);
  stored = ["glm-5.2"];
  assert.deepEqual(await enabledBuildModels(), ["qwen3.8-max", "kimi-k3"], "served from the cache");
  assert.equal(reads, 1);
  invalidateBuildModels();
  assert.deepEqual(await enabledBuildModels(), ["glm-5.2"], "re-read after an admin's toggle");
  assert.equal(reads, 2);
});

test("a failed read keeps the last list, and throws when there is none", async () => {
  setBuildModelsLoader(async () => ["qwen3.8-max"]);
  await enabledBuildModels();
  setBuildModelsLoader(async () => {
    throw new Error("database down");
  });
  await assert.rejects(enabledBuildModels(), /database down/, "the seam clears the cache, so nothing to fall back on");

  let fail = false;
  setBuildModelsLoader(async () => {
    if (fail) throw new Error("database down");
    return ["qwen3.8-max"];
  });
  await enabledBuildModels();
  fail = true;
  invalidateBuildModels();
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.deepEqual(await enabledBuildModels(), ["qwen3.8-max"]);
  } finally {
    console.warn = warn;
  }
});

test("routes without a picked model follow the toggle: default and coded-view coder", async () => {
  const { currentDefaultBuildModel, currentDefaultCoder, enabledBuildModels, setBuildModelsLoader } = await import("../../src/lib/ai/build-models");
  const { isCoder } = await import("../../src/lib/ai/models");
  setBuildModelsLoader(async () => ["qwen3.8-flash", "qwen3-coder-flash"]);
  assert.equal(currentDefaultBuildModel(), undefined, "before the first read: env defaults");
  await enabledBuildModels();
  // QWEN_MODEL_GENERATE (default qwen3.8-max) is off here, so the first switched-on model is the default.
  if (!process.env.QWEN_MODEL_GENERATE || process.env.QWEN_MODEL_GENERATE === "qwen3.8-max") assert.equal(currentDefaultBuildModel(), "qwen3.8-flash");
  assert.equal(currentDefaultCoder("qwen3-coder-plus", isCoder), "qwen3-coder-flash", "env coder off: first switched-on coder");
  assert.equal(currentDefaultCoder("qwen3-coder-flash", isCoder), undefined, "env coder on: keep it");
  setBuildModelsLoader(null);
});
