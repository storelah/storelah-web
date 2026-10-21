/**
 * Customise on a featured template (/build): the base the design model is given (build-chat.ts baseOf) holds only
 * builder components, so it passes the same schema and lint the model's answer is held to, and the prompt names the
 * template's widgets that come back on their own after the build (packages/shared/src/build/carry-widgets.ts).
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
    assert.deepEqual(base.kept, widgets);
    const prompt = designFromBaseUserPrompt("Add a note field", base, null, "2026-10-22");
    for (const title of widgets) assert.ok(prompt.includes(`"${title}"`), title);
    assert.ok(!prompt.includes('"type":"widget"'));
  });
}
