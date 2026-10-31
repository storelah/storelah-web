/**
 * Customise on a featured template (/build): the base the design model is given (build-chat.ts baseOf) holds only
 * builder components, so it passes the same schema and lint the model's answer is held to, and the prompt names the
 * template's widgets that come back on their own after the build, with the limits, goals and costs the reply may set
 * (packages/shared/src/build/carry-widgets.ts).
 * No model is called and nothing is read or written, but build-chat.ts loads the db client, which needs a DATABASE_URL:
 * skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Value } from "@sinclair/typebox/value";
import { BlueprintSchema, lintBlueprint } from "@storelah/shared/build/blueprint";
import { DEFAULT_TEMPLATES } from "@/lib/templates/defaults";
import { designFromBaseUserPrompt } from "@/prompts/PROMPTS-BUILD-APP/DESIGN/user";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to load build-chat.ts";
if (url) process.env.DATABASE_URL = url;

for (const slug of ["personal-finance", "todo-list", "exercise"]) {
  test(`${slug}: the Customise base passes the blueprint schema and lint, its widgets named for the prompt`, { skip }, async () => {
    const { baseOf } = await import("@/lib/ai/build-chat");
    const t = DEFAULT_TEMPLATES.find((x) => x.slug === slug)!;
    const base = baseOf({ name: t.name, spec: t.spec }, null);
    assert.deepEqual([...Value.Errors(BlueprintSchema, base.blueprint)].map((e) => `${e.path}: ${e.message}`), []);
    assert.deepEqual(lintBlueprint(base.blueprint), []);
    const widgets = t.spec.components.filter((c) => c.type === "widget").map((c) => c.title);
    assert.deepEqual(base.kept?.map((k) => k.title), widgets);
    const prompt = designFromBaseUserPrompt("Add a note field", base, null, "2026-10-22");
    for (const title of widgets) assert.ok(prompt.includes(`"${title}"`), title);
    assert.ok(!prompt.includes('"type":"widget"'));
    // Each kept number with its value, and the way to set it.
    for (const k of base.kept ?? []) {
      if (k.limit !== undefined) assert.ok(prompt.includes(`"${k.title}": limit for the ${k.period} ${k.limit}`), k.title);
      if (k.goal !== undefined) assert.ok(prompt.includes(`"${k.title}": goal for the ${k.period} ${k.goal}`), k.title);
      if (k.cost !== undefined) assert.ok(prompt.includes(`"${k.title}": cost for the ${k.period} ${k.cost}`), k.title);
    }
    assert.ok(prompt.includes('put it in "kept"'));
  });
}
