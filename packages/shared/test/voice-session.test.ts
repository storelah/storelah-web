/**
 * The pure half of a voice session (src/voice/session.ts) and of settling a held capture by voice
 * (src/voice/held-settle.ts): what the web page and the Expo app both do with what the agent sends.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { heldTurnId, type IngestEvent } from "../src/voice/contracts";
import {
  AGENT_STATE_LABEL,
  BARGE_IN_SAMPLES,
  HELD_AGENT_STATE_LABEL,
  INGEST_STATUS_LABEL,
  MAX_ALTERNATIVES,
  agentStateOf,
  finalOnClose,
  lastSaid,
  lineId,
  loudReadings,
  mergeEvent,
  pct,
  readRpcResponse,
  sessionTables,
  shownAgentState,
  topAlternatives,
  upsertLine,
  type TranscriptLine,
} from "../src/voice/session";
import {
  changedValues,
  eventOptions,
  eventPlace,
  pickedPlace,
  settleEvent,
  settleFromCapture,
  settledBy,
  unsentEdits,
} from "../src/voice/held-settle";
import type { CaptureResponse } from "../src/domain/dto";

const event = (over: Partial<IngestEvent> = {}): IngestEvent => ({
  record_id: null,
  turn_id: "turn-1",
  status: "needs_clarification",
  table: null,
  table_key: null,
  collection_id: null,
  app: null,
  fields: {},
  columns: [],
  confidence: null,
  alternatives: [],
  said: null,
  at: "2026-10-16T09:00:00+08:00",
  ...over,
});

test("voice session: a later status of the same turn or record replaces its card, a new one goes on top", () => {
  const a = event({ turn_id: "a" });
  const b = event({ turn_id: "b", record_id: "rec-b", status: "saved" });
  let list = mergeEvent([], a);
  list = mergeEvent(list, b);
  assert.deepEqual(
    list.map((e) => e.turn_id),
    ["b", "a"],
  );
  list = mergeEvent(list, event({ turn_id: "other", record_id: "rec-b", status: "undone" }));
  assert.equal(list.length, 2);
  assert.equal(list[0].status, "undone");
  list = mergeEvent(list, event({ turn_id: "a", status: "saved" }));
  assert.equal(list[1].status, "saved");
});

test("voice session: agent deltas append, the person's lines replace, and only the last 40 stay", () => {
  let lines: TranscriptLine[] = [];
  lines = upsertLine(lines, { id: "agent:s1", who: "agent", text: "Saved ", final: false });
  lines = upsertLine(lines, { id: "agent:s1", who: "agent", text: "to Expenses.", final: true });
  assert.equal(lines[0].text, "Saved to Expenses.");
  // A cumulative agent stream (the whole text so far) is not doubled.
  lines = upsertLine(lines, { id: "agent:s1", who: "agent", text: "Saved to Expenses. Done", final: true });
  assert.equal(lines[0].text, "Saved to Expenses. Done");
  lines = upsertLine(lines, { id: "you:u1", who: "you", text: "forty", final: false });
  lines = upsertLine(lines, { id: "you:u1", who: "you", text: "forty ringgit petrol", final: true });
  assert.equal(lines[1].text, "forty ringgit petrol");
  for (let i = 0; i < 50; i++) lines = upsertLine(lines, { id: `you:${i}`, who: "you", text: `${i}`, final: true });
  assert.equal(lines.length, 40);
  assert.equal(lines.at(-1)?.text, "49");
});

test("voice session: line ids, finality, what was said last", () => {
  assert.equal(lineId("you", { "lk.segment_id": "seg" }, "stream"), "you:seg");
  assert.equal(lineId("agent", undefined, "stream"), "agent:stream");
  assert.equal(finalOnClose("agent", {}), true);
  assert.equal(finalOnClose("you", {}), false);
  assert.equal(finalOnClose("you", { "lk.transcription_final": "true" }), true);
  const agent: TranscriptLine = { id: "agent:1", who: "agent", text: "Expenses or Workouts?", final: true };
  const you: TranscriptLine = { id: "you:1", who: "you", text: "expenses", final: true };
  assert.equal(lastSaid([]), null);
  assert.equal(lastSaid([agent]), agent);
  assert.equal(lastSaid([agent, you]), you);
  assert.equal(lastSaid([you, agent]), agent);
});

test("voice session: agent states, their words, and the speaking override", () => {
  assert.equal(agentStateOf("thinking"), "thinking");
  assert.equal(agentStateOf("bogus"), null);
  assert.equal(agentStateOf(undefined), null);
  assert.equal(AGENT_STATE_LABEL.idle, "Ready");
  assert.equal(HELD_AGENT_STATE_LABEL.idle, "Listening");
  assert.equal(shownAgentState("idle", true), "speaking");
  assert.equal(shownAgentState("thinking", false), "thinking");
});

test("voice session: barge-in counts loud readings only while speaking", () => {
  let n = 0;
  for (let i = 0; i < BARGE_IN_SAMPLES; i++) n = loudReadings(n, true, 0.2);
  assert.equal(n, BARGE_IN_SAMPLES);
  assert.equal(loudReadings(n, true, 0.01), 0);
  assert.equal(loudReadings(5, false, 0.9), 0);
});

test("voice session: tables seen, and RPC replies", () => {
  const e = event({
    table: "Expenses",
    table_key: "t0",
    alternatives: [{ table: "Workouts", table_key: "t1", collection_id: "c1", app: "Fit", probability: 0.2 }],
  });
  assert.deepEqual(sessionTables([e]), [
    { key: "t0", label: "Expenses" },
    { key: "t1", label: "Workouts" },
  ]);
  assert.deepEqual(readRpcResponse(JSON.stringify({ ok: true })), {});
  assert.equal(readRpcResponse(JSON.stringify({ ok: true, event: e })).event?.table, "Expenses");
  assert.throws(() => readRpcResponse(JSON.stringify({ ok: false, error: "No entry waiting." })), /No entry waiting/);
});

test("held settle: from the capture, then from the agent's events", () => {
  const result = {
    capture: {
      id: "cap-1",
      decision: {
        suggestions: [
          { collectionId: "c1", label: "Expenses", appName: "Money", probability: 0.6 },
          { collectionId: "c2", label: "Workouts", appName: "Fit", probability: 0.3 },
        ],
      },
      entries: [{ amount: 40 }],
      collectionId: "c1",
    },
    collection: {
      id: "c1",
      key: "expenses",
      label: "Expenses",
      appSlug: "money",
      appName: "Money",
      fields: [{ key: "amount", label: "Amount", type: "currency", options: {} }],
    },
    suggestionFields: { c2: [{ key: "km", label: "Distance", type: "number", options: {} }] },
  } as unknown as CaptureResponse;
  const s = settleFromCapture(result);
  assert.deepEqual(
    s.options.map((o) => [o.collectionId, o.app, o.p]),
    [
      ["c1", "Money", 0.6],
      ["c2", "Fit", 0.3],
    ],
  );
  assert.equal(s.place?.collectionId, "c1");
  assert.deepEqual(s.data, { amount: 40 });
  assert.deepEqual(pickedPlace(result, s.options[1]).columns, [
    { key: "km", label: "Distance", type: "number", options: {} },
  ]);

  const mine = event({
    turn_id: heldTurnId("cap-1"),
    status: "needs_clarification",
    collection_id: "c2",
    table: "Workouts",
    app: "Fit",
    alternatives: [{ table: "Workouts", table_key: "t1", collection_id: "c2", app: "Fit", probability: 0.9 }],
  });
  assert.equal(settleEvent([event(), mine], "cap-1"), mine);
  assert.equal(settleEvent([event()], "cap-1"), null);
  assert.equal(settledBy(mine), false);
  assert.equal(settledBy({ ...mine, status: "confirmed" }), true);
  assert.deepEqual(eventOptions(mine), [{ collectionId: "c2", table: "Workouts", app: "Fit", p: 0.9 }]);
  assert.equal(eventOptions(event()), null);
  assert.equal(eventPlace(mine)?.collectionId, "c2");
  assert.equal(eventPlace(event()), null);
});

test("held settle: edits send only changes, and echoed edits drop out", () => {
  assert.deepEqual(changedValues({ a: 1, b: 2 }, { a: 1, b: 3 }), { b: 2 });
  assert.deepEqual(unsentEdits({ a: 1, b: 5 }, { a: 1, b: 2 }), { b: 5 });
});

test("entry card: a word for every status, whole percents, and the likeliest tables first", () => {
  assert.equal(INGEST_STATUS_LABEL.needs_clarification, "Needs an answer");
  assert.equal(INGEST_STATUS_LABEL.undone, "Undone");
  assert.equal(pct(0.874), "87%");
  assert.equal(pct(1), "100%");
  const alt = (table_key: string, probability: number) => ({
    table: table_key,
    table_key,
    collection_id: `c-${table_key}`,
    app: "A",
    probability,
  });
  const alternatives = [alt("a", 0.1), alt("b", 0.5), alt("c", 0.05), alt("d", 0.2), alt("e", 0.15)];
  const top = topAlternatives(event({ alternatives }));
  assert.equal(top.length, MAX_ALTERNATIVES);
  assert.deepEqual(
    top.map((a) => a.table_key),
    ["b", "d", "e", "a"],
  );
  assert.equal(alternatives[0].table_key, "a", "the event's own list is left as it was");
  assert.deepEqual(topAlternatives(event({ alternatives: [] })), []);
});
