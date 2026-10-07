/** keepToEntry: a session opened on a held entry (the record button's drawer) answers nothing but that entry. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PendingRecord } from "../contracts";
import { ENTRY_FILED, ONLY_THIS_ENTRY } from "../router/templates";
import { keepToEntry } from "../session/focus";
import type { Outcome } from "../session/process";
import type { SessionState } from "../session/state";

const PENDING: PendingRecord = { turnId: "held:x", transcript: "Paid 300 today", tableKey: null, candidateKeys: ["t0", "t1"], data: {}, missing: [], question: "Expenses or Spending?", createdAt: 0, captureId: "x" };

function stateWith(pending: PendingRecord | null) {
  const history: string[] = [];
  const state = { pending, pushHistory: (_role: string, text: string) => history.push(text) } as unknown as SessionState;
  return { state, history };
}

test("a question or chat is not handed to the LLM: the open question is asked again", () => {
  const { state, history } = stateWith(PENDING);
  const out = keepToEntry(state, { kind: "answer", say: null, note: null, route: "llm" });
  assert.deepEqual(out, { kind: "stop", say: `${ONLY_THIS_ENTRY} Expenses or Spending?`, route: "llm" });
  assert.deepEqual(history, [out.kind === "stop" ? out.say : ""]);
});

test("a save that would also answer a question keeps only its own line", () => {
  const { state, history } = stateWith(PENDING);
  const out = keepToEntry(state, { kind: "answer", say: "Saved 300 to Spending.", note: "(System note: …)", route: "save" });
  assert.deepEqual(out, { kind: "stop", say: "Saved 300 to Spending.", route: "save" });
  assert.deepEqual(history, []);
});

test("a stop outcome passes through untouched", () => {
  const { state } = stateWith(PENDING);
  const stop: Outcome = { kind: "stop", say: "Expenses or Spending?", route: "clarify" };
  assert.equal(keepToEntry(state, stop), stop);
});

test("once the entry is filed, anything else is told so", () => {
  const { state } = stateWith(null);
  assert.deepEqual(keepToEntry(state, { kind: "answer", say: null, note: null, route: "llm" }), { kind: "stop", say: ENTRY_FILED, route: "llm" });
});
