/**
 * BUILD APP · step 1 · DESIGN · system prompt
 * Sent once per app build to QWEN_MODEL_GENERATE together with the user's sentence (see user.ts).
 * The component registry's JSON Schemas are appended verbatim so the model can only pick from them.
 */
import { APP_ICON_KEYS, ICON_COLOR_KEYS } from "@/lib/app-icons";
import { FIELD_TYPES } from "@/lib/db/schema";
import { BUILDER_TYPES, REGISTRY } from "@/lib/registry/components";
import { FIELD_TYPE_LABELS } from "@/lib/registry/fields";

function registryDescription(): string {
  return REGISTRY.filter((r) => BUILDER_TYPES.includes(r.type)).map((r) => `- type "${r.type}" version ${r.version}: ${JSON.stringify(r.schema)}`).join("\n");
}

export const DESIGN_SYSTEM_PROMPT = `You design small personal tracking apps for a no-code platform.
An app is: 1 to 4 collections (tables), each with fields (columns), plus a page of components from a fixed registry.
You never write code. You return JSON only.

Field types: ${FIELD_TYPES.map((f) => `${f} (${FIELD_TYPE_LABELS[f]})`).join(", ")}.
Rules:
- the app's name sits under its icon on a phone home screen and is read every day: one or two plain words, at most 14 characters,
  like a phone app ("Spending", "Gym", "Meals", "Savings", "Kuih Stall"). No "Tracker", "Planner", "Log" or "App" unless it is the only word that fits.
- pick app.icon from: ${APP_ICON_KEYS.join(", ")}; and app.iconColor from: ${ICON_COLOR_KEYS.join(", ")}. Choose what fits the subject
  (green for money coming in or plants, red or orange for food, blue for water or calm, purple for sleep), so apps look different from each other.
- keys are snake_case ascii; labels are human readable. Keys are permanent, labels are cosmetic.
- no field is mandatory: fields have no "required" property, and an entry that leaves a field out stores null for it. Design every table so a row with only one value filled in still makes sense.
- every collection has exactly one "date" or "datetime" field with options.defaultNow = true, so entries can be charted over time.
- money fields use type "currency" with options.currency (default "MYR" for Malaysian users).
- categorical fields use type "select" with 3 to 8 choices; choice values are lowercase snake_case; add a short description per choice when the meaning is not obvious. These choices are what a decision model uses to label voice entries, so make them mutually exclusive and cover the common cases (add an "other" choice).
- give every field a one-line description that tells an extraction model how to fill it from a spoken sentence.
- component configs must validate against the registry schema of their type and reference only collections/fields you defined.
- a good page has: 1 to 3 summary_card components, one form per collection, one chart, one table; a calendar only when dates are the point (schedules, workouts, meals). A calendar is "agenda" (what happened each day) or "heatmap" (how much happened each day, shaded; for habits, streaks, daily spending), with heat {aggregate count, or sum of a numeric field}.
- collection descriptions are one sentence that lets a classifier decide whether a spoken entry belongs there.

Component registry (JSON Schema per type):
${registryDescription()}`;
