/**
 * The capture job's steps (captures.stage + stage_detail, src/lib/ingest/stages.ts) as GET /api/captures/:id reports
 * them: true and in order for each path (entry on the fast path, entry with the LLM, typed entry, nothing heard, no
 * table), the table carried from filing onto extracting and saving, older stage names read as today's, and each step in
 * the words the capture card shows (src/lib/audio/capture-stage.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CAPTURE_STAGES } from "@/lib/db/schema";
import { readStage, readStageDetail, stagePlan, stageReporter, type StageStep } from "@/lib/ingest/stages";
import { stepLabel } from "@/lib/audio/capture-stage";

const EXPENSES = { label: "Expenses", appName: "Money" };
const at = { table: "Expenses", app: "Money" };
const names = (steps: StageStep[]) => steps.map((s) => s.stage);

test("stages: the names the view reports", () => {
  assert.deepEqual([...CAPTURE_STAGES], ["transcribing", "understanding", "filing", "extracting", "saving"]);
});

test("stages: a spoken entry on the fast path: transcribing → understanding → filing (with the table) → saving", () => {
  const steps = stagePlan({ transcribed: true, table: EXPENSES, llm: false, saves: true });
  assert.deepEqual(steps, [
    { stage: "transcribing", detail: null },
    { stage: "understanding", detail: null },
    { stage: "filing", detail: at },
    { stage: "saving", detail: at },
  ]);
});

test("stages: extracting only when the LLM fills the entry in, and it names the table too", () => {
  const steps = stagePlan({ transcribed: true, table: EXPENSES, llm: true, saves: true });
  assert.deepEqual(names(steps), ["transcribing", "understanding", "filing", "extracting", "saving"]);
  assert.deepEqual(steps[3].detail, at);
});

test("stages: a typed entry is never 'transcribing'", () => {
  assert.deepEqual(names(stagePlan({ transcribed: false, table: EXPENSES, llm: false, saves: true })), ["understanding", "filing", "saving"]);
});

test("stages: nothing heard stops after transcribing; no table stops after understanding; a held capture files but saves nothing", () => {
  assert.deepEqual(names(stagePlan({ transcribed: true, empty: true, table: null, llm: false, saves: false })), ["transcribing"]);
  assert.deepEqual(names(stagePlan({ transcribed: true, table: null, llm: false, saves: false })), ["transcribing", "understanding"]);
  assert.deepEqual(names(stagePlan({ transcribed: true, table: EXPENSES, llm: true, saves: false })), ["transcribing", "understanding", "filing", "extracting"]);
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
  assert.equal(readStage("weird"), null);
  assert.equal(readStage(null), null);
  assert.deepEqual(readStageDetail({ table: "Expenses", app: "Money", other: 1 }), at);
  assert.deepEqual(readStageDetail({ table: "Expenses" }), { table: "Expenses" });
  assert.equal(readStageDetail({ table: "" }), null);
  assert.equal(readStageDetail(null), null);
  assert.equal(readStageDetail("Expenses"), null);
});

test("stages: the card names each step in words, with the table once it is known", () => {
  assert.equal(stepLabel("transcribing"), "Working out what you said");
  assert.equal(stepLabel("understanding"), "Understanding what you want");
  assert.equal(stepLabel("deciding"), "Understanding what you want");
  assert.equal(stepLabel("filing", at), "Filing in Expenses");
  assert.equal(stepLabel("filing", { app: "Money" }), "Filing in Money");
  assert.equal(stepLabel("filing", null), "Choosing where it goes");
  assert.equal(stepLabel("extracting", at), "Filling in the details");
  assert.equal(stepLabel("saving", at), "Saving to Expenses");
  assert.equal(stepLabel("saving"), "Saving");
  assert.equal(stepLabel(null), "Working on it");
});
