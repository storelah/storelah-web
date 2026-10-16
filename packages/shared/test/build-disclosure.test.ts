import assert from "node:assert/strict";
import { test } from "node:test";

import { BUILD_AI_DISCLOSURE, needsBuildDisclosure, VIEW_AI_DISCLOSURE } from "../src/build/disclosure";
import type { SharedBuildChatMessage } from "../src/build/tools";

type Part = SharedBuildChatMessage["parts"][number];

const reply = (...parts: Part[]): SharedBuildChatMessage => ({ id: "a1", role: "assistant", parts });
const said = (text: string): Part => ({ type: "text", text });
const proposed = (state: "input-streaming" | "input-available" | "output-error"): Part =>
  state === "output-error"
    ? {
        type: "tool-show_structure",
        toolCallId: "s1",
        state,
        input: { tables: [{ name: "Workouts", fields: [{ name: "Exercise", type: "text" }] }] },
        errorText: "Too many tables",
      }
    : state === "input-streaming"
      ? { type: "tool-show_structure", toolCallId: "s1", state, input: undefined }
      : {
          type: "tool-show_structure",
          toolCallId: "s1",
          state,
          input: { tables: [{ name: "Workouts", fields: [{ name: "Exercise", type: "text" }] }] },
        };
const asked: Part = {
  type: "tool-ask_preference",
  toolCallId: "q1",
  state: "input-available",
  input: { question: "How often?", options: ["Once", "Twice"] },
};
const built: Part = {
  type: "tool-build_app",
  toolCallId: "b1",
  state: "output-available",
  input: { brief: "Gym log" },
  output: {
    slug: "gym-log",
    name: "Gym log",
    description: "Your workouts",
    tables: [{ label: "Workouts", fields: ["Exercise", "Weight"] }],
    need: { pain: "Losing track of lifts", decision: "Whether to add weight", rules: [] },
  },
};

const askRefused: Part = {
  type: "tool-ask_preference",
  toolCallId: "q2",
  state: "output-error",
  input: { question: "How often?", options: ["Once", "Twice"] },
  errorText: "Bad question",
};
const buildFailed: Part = {
  type: "tool-build_app",
  toolCallId: "b2",
  state: "output-error",
  input: { brief: "Gym log" },
  errorText: "Could not save",
};
const buildStopped: Part = {
  type: "tool-build_app",
  toolCallId: "b3",
  state: "input-available",
  input: { brief: "Gym log" },
};
const designFailed: Part = {
  type: "tool-design_view",
  toolCallId: "d1",
  state: "output-error",
  input: { slug: "gym-log", request: "Weight this week" },
  errorText: "No data",
};
const designStopped: Part = {
  type: "tool-design_view",
  toolCallId: "d2",
  state: "input-available",
  input: { slug: "gym-log", request: "Weight this week" },
};

test("the two disclosures are distinct sentences", () => {
  assert.match(BUILD_AI_DISCLOSURE, /AI/);
  assert.match(VIEW_AI_DISCLOSURE, /AI/);
  assert.notEqual(BUILD_AI_DISCLOSURE, VIEW_AI_DISCLOSURE);
});

test("the builder's words and tool steps carry the disclosure; the person's words and an empty reply do not", () => {
  assert.equal(needsBuildDisclosure(reply(said("Here is the plan."))), true);
  assert.equal(needsBuildDisclosure(reply(said("Here is the plan."), asked)), true);
  assert.equal(needsBuildDisclosure(reply()), false);
  assert.equal(needsBuildDisclosure(reply({ type: "step-start" }, said("  "))), false);
  assert.equal(needsBuildDisclosure({ id: "u1", role: "user", parts: [said("Track my lifts")] }), false);
});

test("a reply ending on a card that says it itself is not told twice", () => {
  // The proposed tables and the finished app say it under themselves.
  assert.equal(needsBuildDisclosure(reply(said("Here is the plan."), proposed("input-available"))), false);
  assert.equal(needsBuildDisclosure(reply(built, { type: "step-start" })), false);
  // Words after the card are the builder's too.
  assert.equal(needsBuildDisclosure(reply(built, said("Your gym log is ready."))), true);
  // A proposal that never arrived or was refused draws nothing, so the words before it are the end.
  assert.equal(needsBuildDisclosure(reply(said("Here is the plan."), proposed("output-error"))), true);
});

test("a reply that draws nothing or ends on a failure line has nothing made to check", () => {
  assert.equal(needsBuildDisclosure(reply(proposed("input-streaming"))), false);
  assert.equal(needsBuildDisclosure(reply(proposed("output-error"))), false);
  assert.equal(needsBuildDisclosure(reply(said("Building it now."), buildFailed)), false);
  assert.equal(needsBuildDisclosure(reply(said("Building it now."), buildStopped)), false);
  assert.equal(needsBuildDisclosure(reply(said("Here is a view."), designFailed)), false);
  assert.equal(needsBuildDisclosure(reply(said("Here is a view."), designStopped)), false);
  // A refused question shows nothing either.
  assert.equal(needsBuildDisclosure(reply(askRefused)), false);
});
