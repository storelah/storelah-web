import assert from "node:assert/strict";
import { test } from "node:test";

import { buildAppSteps, hasBuilt, waiting } from "../src/build/chat";
import type { SharedBuildChatMessage } from "../src/build/tools";

type Part = SharedBuildChatMessage["parts"][number];

const reply = (...parts: Part[]): SharedBuildChatMessage => ({ id: "a1", role: "assistant", parts });
const said = (text: string): Part => ({ type: "text", text });
const asked = (state: "input-available" | "output-available"): Part =>
  state === "output-available"
    ? {
        type: "tool-ask_preference",
        toolCallId: "q1",
        state,
        input: { question: "How often?", options: ["Once", "Twice"] },
        output: "Once",
      }
    : {
        type: "tool-ask_preference",
        toolCallId: "q1",
        state,
        input: { question: "How often?", options: ["Once", "Twice"] },
      };
const progress = (id: string, steps: string[]): Part => ({
  type: "data-progress",
  id,
  data: { steps, state: "working" },
});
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

test("a reply is waiting until it shows something, and again once its last tool has finished", () => {
  // Started, nothing visible yet: a step marker, a progress report and blank text draw nothing.
  assert.equal(waiting(reply()), true);
  assert.equal(waiting(reply({ type: "step-start" }, progress("b1", ["Reading"]), said("  "))), true);
  // Words, or a tool still running (it shows its own line), fill the screen.
  assert.equal(waiting(reply({ type: "step-start" }, said("Here is the plan."))), false);
  assert.equal(waiting(reply(asked("input-available"))), false);
  // The last tool has its result and the next step has not begun.
  assert.equal(waiting(reply(asked("output-available"))), true);
  assert.equal(waiting(reply(asked("output-available"), { type: "step-start" })), true);
  assert.equal(waiting(reply(asked("output-available"), said("Twice it is."))), false);
});

test("the conversation has built an app only once a build_app call has its result", () => {
  const user: SharedBuildChatMessage = { id: "u1", role: "user", parts: [said("Track my lifts")] };
  assert.equal(hasBuilt([]), false);
  assert.equal(hasBuilt([user, reply(said("Working on it."))]), false);
  assert.equal(
    hasBuilt([
      user,
      reply({ type: "tool-build_app", toolCallId: "b1", state: "input-available", input: { brief: "x" } }),
    ]),
    false,
  );
  assert.equal(hasBuilt([user, reply(said("Done."), built)]), true);
});

test("a build shows the stages its call reported, or its first stage until one comes", () => {
  assert.deepEqual(buildAppSteps(reply(), "b1"), ["Reading your request"]);
  assert.deepEqual(buildAppSteps(reply(progress("b1", [])), "b1"), ["Reading your request"]);
  // Another call's report is not this one's.
  assert.deepEqual(buildAppSteps(reply(progress("b0", ["Old build"])), "b1"), ["Reading your request"]);
  assert.deepEqual(
    buildAppSteps(reply(progress("b0", ["Old build"]), progress("b1", ["Reading", "Making tables"])), "b1"),
    ["Reading", "Making tables"],
  );
});
