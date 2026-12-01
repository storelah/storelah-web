/**
 * The capture job's steps (captures.stage + stage_detail, src/lib/ingest/stages.ts) as GET /api/captures/:id reports
 * them: true and in order for each path (an entry with no extracting step, as older jobs reported it; an entry EXTRACT
 * fills in, every capture today; a typed entry, nothing heard, no table), the table carried from filing onto extracting and saving, older stage names read as today's, and each step in
 * the words the capture card shows (src/lib/audio/capture-stage.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CAPTURE_STAGES } from "@/lib/db/schema";
import { readStage, readStageDetail, stagePlan, stageReporter, type StageStep } from "@/lib/ingest/stages";
import { stepLabel } from "@/lib/audio/capture-stage";

const EXPENSES = { label: "Expenses", appName: "Money", appSlug: "money", id: "col-1" };
const at = { table: "Expenses", app: "Money" };
const routedAt = { table: "Expenses", app: "Money", appSlug: "money", collectionId: "col-1" };
const names = (steps: StageStep[]) => steps.map((s) => s.stage);

test("stages: the names the view reports", () => {
  assert.deepEqual([...CAPTURE_STAGES], ["transcribing", "understanding", "filing", "routed", "extracting", "saving"]);
});

test("stages: a spoken entry with no extracting step (older jobs): transcribing → understanding → routed (table, app, slug, id) → saving", () => {
  const steps = stagePlan({ transcribed: true, table: EXPENSES, llm: false, saves: true });
  assert.deepEqual(steps, [
    { stage: "transcribing", detail: null },
    { stage: "understanding", detail: null },
    { stage: "routed", detail: routedAt },
    { stage: "saving", detail: routedAt },
  ]);
});

test("stages: extracting when EXTRACT fills the entry in (every capture today), and it names the routed table too", () => {
  const steps = stagePlan({ transcribed: true, table: EXPENSES, llm: true, saves: true });
  assert.deepEqual(names(steps), ["transcribing", "understanding", "routed", "extracting", "saving"]);
  assert.deepEqual(steps[3].detail, routedAt);
});

test("stages: a typed entry is never 'transcribing'", () => {
  assert.deepEqual(names(stagePlan({ transcribed: false, table: EXPENSES, llm: false, saves: true })), ["understanding", "routed", "saving"]);
});

test("stages: nothing heard stops after transcribing; no table stops after understanding; a held capture files (never routed) and saves nothing", () => {
  assert.deepEqual(names(stagePlan({ transcribed: true, empty: true, table: null, llm: false, saves: false })), ["transcribing"]);
  assert.deepEqual(names(stagePlan({ transcribed: true, table: null, llm: false, saves: false })), ["transcribing", "understanding"]);
  const held = stagePlan({ transcribed: true, table: EXPENSES, held: true, llm: true, saves: false });
  assert.deepEqual(names(held), ["transcribing", "understanding", "filing", "extracting"]);
  assert.deepEqual(held[2].detail, at);
});

test("stages: routed but nothing saved (held after routing for missing details) stops after routed / extracting", () => {
  assert.deepEqual(names(stagePlan({ transcribed: true, table: EXPENSES, llm: true, saves: false })), ["transcribing", "understanding", "routed", "extracting"]);
});

test("stages: the reporter never repeats a step and drops the table when a new capture phase starts", () => {
  const out: StageStep[] = [];
  const report = stageReporter((s) => out.push(s));
  report("understanding");
  report("understanding");
  report("filing", at);
  report("filing", at);
  report("saving");
  assert.deepEqual(names(out), ["understanding", "filing", "saving"]);
  assert.deepEqual(out[2].detail, at);
  // No listener: nothing to call.
  stageReporter(undefined)("transcribing");
});

test("stages: stored values are read as today's names; detail keeps only a table and an app", () => {
  assert.equal(readStage("deciding"), "understanding");
  assert.equal(readStage("filing"), "filing");
  assert.equal(readStage("routed"), "routed");
  assert.equal(readStage("weird"), null);
  assert.equal(readStage(null), null);
  assert.deepEqual(readStageDetail({ table: "Expenses", app: "Money", other: 1 }), at);
  assert.deepEqual(readStageDetail({ table: "Expenses" }), { table: "Expenses" });
  assert.equal(readStageDetail({ table: "" }), null);
  assert.equal(readStageDetail(null), null);
  assert.equal(readStageDetail("Expenses"), null);
  assert.deepEqual(readStageDetail({ ...routedAt, appSlug: "", extra: true }), { table: "Expenses", app: "Money", collectionId: "col-1" });
});

test("stages: the card names each step in words, with the table once it is known", () => {
  assert.equal(stepLabel("transcribing"), "Working out what you said");
  assert.equal(stepLabel("understanding"), "Understanding what you want");
  assert.equal(stepLabel("deciding"), "Understanding what you want");
  assert.equal(stepLabel("filing", at), "Choosing where to save");
  assert.equal(stepLabel("filing", { app: "Money" }), "Choosing where to save");
  assert.equal(stepLabel("filing", null), "Choosing where to save");
  assert.equal(stepLabel("routed", routedAt), "Saving to Money");
  assert.equal(stepLabel("routed", { table: "Expenses" }), "Saving to Expenses");
  assert.equal(stepLabel("extracting", at), "Filling in the details");
  assert.equal(stepLabel("saving", at), "Saving to Expenses");
  assert.equal(stepLabel("saving"), "Saving…");
  assert.equal(stepLabel(null), "Saving…");
});

test("stages: a spoken change is understood, then saved to its entry's table, never routed or filled in", () => {
  const change = { table: "Expenses", app: "Expenses", applied: true };
  assert.deepEqual(
    stagePlan({ transcribed: true, table: null, llm: false, saves: true, change }).map((s) => [s.stage, s.detail?.table ?? null]),
    [
      ["transcribing", null],
      ["understanding", null],
      ["saving", "Expenses"],
    ],
  );
  // Refused or aimed at a locked number: it stops after understanding (the card never says Saving).
  assert.deepEqual(stagePlan({ transcribed: false, table: null, llm: false, saves: false, change: { ...change, applied: false } }).map((s) => s.stage), ["understanding"]);
});
