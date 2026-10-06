/**
 * Intent & handoff: the shared intent question in the web capture's DECIDE request, the hand-off threshold rule, what
 * the pipeline does per intent, "Save as entry" (force ingest), and the voice agent's side of a handed-off capture
 * (submit_text payload, tenant/user check, acknowledgement, correction seeding). No network, no database, no models.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { INTENTS, type Intent, type JevAnswer, type RouterCall, type TurnState } from "../contracts";
import { parseValues } from "../extract/parse";
import { decideRoute } from "../router/decide";
import { buildRouterQuestions } from "../router/questions";
import { HANDOFF_ACKS, UNDONE, wordCount } from "../router/templates";
import { ackFor, captureReplyOf, forcedCall, replyNote, replyToCapture, seedLast, SubmitTextPayload, verifyCapture, type HandoffStore, type ReplyDeps, type SavedRecord } from "../session/handoff";
import type { LastRecord } from "../session/state";
import { STARTUP_PHRASES } from "../speech/phrase-cache";
import { REQUEST_KINDS } from "@/lib/usage/latency";
import { captureIntent, handoffAction, INTENT_CRITERIA } from "@/lib/ingest/intent";
import { forceIngest, type ForceIngestStore, type JobRow } from "@/lib/ingest/jobs";
import { buildQuestions } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions";
import { CLOCK, SCHEMA, TODAY, tableKeyOf } from "./fixtures/schema";

const T = { table: 0.6, margin: 0.2, label: 0.5, intent: 0.5, pick: 0.6 };
const CAPTURE = "11111111-2222-4333-8444-555555555555";
const TENANT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

const dist = (choice: string, p: number): JevAnswer => ({ choice, probabilities: { [choice]: p, [choice === "ingest" ? "query" : "ingest"]: 1 - p }, confidence: 0.9 });

// ---------- The intent question ----------

test("the web capture asks the intent question in its one Jev request, with the agent's options and wording", () => {
  const q = buildQuestions([], parseValues("how much did I spend this week", CLOCK));
  assert.ok(q.intent, "intent question missing");
  assert.equal(q.intent.type, "choice");
  assert.deepEqual(Object.keys(q.intent.criteria), [...INTENTS]);
  assert.deepEqual(Object.keys(q.intent.criteria), ["ingest", "query", "ingest_and_query", "correction", "other"]);
  // Same criteria as the voice agent's router (one shared definition).
  const agent = buildRouterQuestions(SCHEMA, turn("how much did I spend this week"), parseValues("how much did I spend this week", CLOCK));
  assert.deepEqual(agent.intent.criteria, q.intent.criteria);
  for (const i of INTENTS) assert.deepEqual(q.intent.criteria[i], INTENT_CRITERIA[i]);
});

// ---------- The hand-off rule ----------

test("handoff: not ingest AND P(choice) ≥ CAPTURE_T_HANDOFF; unsure means normal ingestion", () => {
  assert.equal(captureIntent(dist("query", 0.7), 0.6)!.handoff, true);
  assert.equal(captureIntent(dist("query", 0.6), 0.6)!.handoff, true, "the threshold itself hands off");
  assert.equal(captureIntent(dist("query", 0.55), 0.6)!.handoff, false);
  assert.equal(captureIntent(dist("correction", 0.9), 0.6)!.handoff, true);
  assert.equal(captureIntent(dist("other", 0.95), 0.6)!.handoff, true);
  assert.equal(captureIntent(dist("ingest_and_query", 0.8), 0.6)!.handoff, true);
  assert.equal(captureIntent(dist("ingest", 0.99), 0.6)!.handoff, false, "adding data never hands off");
  assert.equal(captureIntent(dist("query", 0.7), 0.8)!.handoff, false, "a stricter threshold");
  assert.equal(captureIntent(undefined, 0.6), null, "not answered");
  assert.equal(captureIntent({ choice: "nonsense", probabilities: {}, confidence: 1 }, 0.6), null);
  // Qwen fallback: only the choice's own probability (= confidence) is known.
  const q = captureIntent({ choice: "query", probabilities: { query: 0.8 }, confidence: 0.8 }, 0.6)!;
  assert.equal(q.handoff, true);
  assert.deepEqual(Object.keys(q.probabilities), [...INTENTS], "every intent in the stored distribution");
  assert.equal(q.probabilities.ingest, 0);
});

test("what the pipeline does per intent: handed_off for query / correction / other, ingested otherwise", () => {
  const at = (choice: Intent, p = 0.9) => handoffAction(captureIntent(dist(choice, p), 0.6));
  assert.equal(at("query"), "handoff");
  assert.equal(at("correction"), "handoff");
  assert.equal(at("other"), "handoff");
  assert.equal(at("ingest_and_query"), "ingest", "saved as today AND handed off for the question");
  assert.equal(at("ingest"), "ingest");
  assert.equal(at("query", 0.4), "ingest", "unsure: no hand-off");
  assert.equal(handoffAction(null), "ingest", "no intent answer");
  // "Save as entry": the intent is kept but handoff is off, so it is ingested.
  assert.equal(handoffAction({ ...captureIntent(dist("query", 0.9), 0.6)!, handoff: false, forced: true }), "ingest");
});

// ---------- Save as entry ----------

function memStore(status: string | null) {
  const row: JobRow = { id: CAPTURE, tenantId: TENANT, kind: "voice", mediaKey: "k.wav", transcript: "how much today", appId: null, userId: "u1", clientKey: null, status: status ?? "", attempts: 1, updatedAt: new Date(0) };
  const calls: string[] = [];
  const store: ForceIngestStore = {
    async status(tenantId, id) {
      calls.push("status");
      return status !== null && tenantId === TENANT && id === CAPTURE ? row.status : null;
    },
    async claimHandedOff() {
      calls.push("claim");
      await Promise.resolve();
      if (row.status !== "handed_off") return null;
      row.status = "processing";
      return { ...row };
    },
    async releaseHandedOff() {
      calls.push("release");
      if (row.status === "processing") row.status = "handed_off";
    },
  };
  return { store, row, calls };
}

test("force ingest runs a handed-off capture once, into the same row; again is a no-op", async () => {
  const { store, row } = memStore("handed_off");
  const runs: JobRow[] = [];
  const run = async (r: JobRow) => {
    runs.push(r);
    row.status = "saved";
  };
  assert.equal(await forceIngest(store, TENANT, CAPTURE, run), "ingested");
  assert.equal(runs.length, 1);
  assert.equal(runs[0].id, CAPTURE);
  assert.equal(runs[0].transcript, "how much today");
  assert.equal(await forceIngest(store, TENANT, CAPTURE, run), "unchanged");
  assert.equal(runs.length, 1);
});

test("force ingest: two taps at once run it once; unknown or not handed off is untouched; a failed run is released", async () => {
  const a = memStore("handed_off");
  let runs = 0;
  const run = async () => {
    runs++;
    a.row.status = "saved";
  };
  const both = await Promise.all([forceIngest(a.store, TENANT, CAPTURE, run), forceIngest(a.store, TENANT, CAPTURE, run)]);
  assert.deepEqual(both.sort(), ["ingested", "unchanged"]);
  assert.equal(runs, 1);

  assert.equal(await forceIngest(memStore(null).store, TENANT, CAPTURE, run), "not_found");
  assert.equal(await forceIngest(memStore("handed_off").store, "another-tenant", CAPTURE, run), "not_found");
  const saved = memStore("saved");
  assert.equal(await forceIngest(saved.store, TENANT, CAPTURE, run), "unchanged");
  assert.deepEqual(saved.calls, ["status"], "a saved capture is not claimed");

  const b = memStore("handed_off");
  await assert.rejects(
    forceIngest(b.store, TENANT, CAPTURE, async () => {
      throw new Error("provider down");
    }),
    /provider down/,
  );
  assert.equal(b.row.status, "handed_off", "the person can tap again");
});

// ---------- The voice agent: submit_text ----------

test("submit_text payload: plain text, or a handed-off capture; bad fields are rejected", () => {
  assert.equal(SubmitTextPayload.safeParse({ text: "lunch 12" }).success, true);
  const full = SubmitTextPayload.safeParse({ text: " how much today? ", capture_id: CAPTURE, intent: "query", already_saved: false });
  assert.ok(full.success);
  assert.equal(full.data.text, "how much today?");
  assert.deepEqual(captureReplyOf(full.data), { captureId: CAPTURE, intent: "query", alreadySaved: false });
  assert.deepEqual(captureReplyOf({ text: "x", capture_id: CAPTURE }), { captureId: CAPTURE, intent: null, alreadySaved: false });
  assert.equal(captureReplyOf({ text: "x", intent: "query", already_saved: true }), null, "intent without capture_id is a plain typed entry");
  for (const bad of [
    { text: "" },
    { text: "   " },
    { text: "x".repeat(1001) },
    { text: "x", capture_id: "not-a-uuid" },
    { text: "x", capture_id: CAPTURE, intent: "delete_everything" },
    { text: "x", capture_id: CAPTURE, already_saved: "yes" },
    { capture_id: CAPTURE },
  ]) {
    assert.equal(SubmitTextPayload.safeParse(bad).success, false, JSON.stringify(bad).slice(0, 80));
  }
});

function fakeStore(owner: { tenantId: string; userId: string | null } | null, saved: SavedRecord | null = null): HandoffStore & { lookups: string[] } {
  const lookups: string[] = [];
  return {
    lookups,
    async capture(tenantId, id) {
      lookups.push(`capture:${tenantId}`);
      // RLS: another tenant's capture is invisible.
      return owner && owner.tenantId === tenantId && id === CAPTURE ? { userId: owner.userId, status: "handed_off" } : null;
    },
    async lastSaved(tenantId, userId) {
      lookups.push(`last:${tenantId}:${userId}`);
      return saved;
    },
  };
}

test("the capture must be this tenant's and this user's", async () => {
  assert.deepEqual(await verifyCapture(fakeStore({ tenantId: TENANT, userId: "u1" }), TENANT, "u1", CAPTURE), { ok: true });
  assert.deepEqual(await verifyCapture(fakeStore({ tenantId: "other", userId: "u1" }), TENANT, "u1", CAPTURE), { ok: false, error: "No such capture." });
  assert.deepEqual(await verifyCapture(fakeStore({ tenantId: TENANT, userId: "u2" }), TENANT, "u1", CAPTURE), { ok: false, error: "Not your capture." });
  assert.deepEqual(await verifyCapture(fakeStore({ tenantId: TENANT, userId: null }), TENANT, "u1", CAPTURE), { ok: false, error: "Not your capture." });
  assert.deepEqual(await verifyCapture(fakeStore(null), TENANT, "u1", CAPTURE), { ok: false, error: "No such capture." });
});

test("the acknowledgement is a fixed line of at most 6 words, cached from startup", () => {
  for (const intent of [...INTENTS, null]) {
    for (const saved of [true, false]) {
      const ack = ackFor(intent, saved);
      assert.ok(wordCount(ack) <= 6, `"${ack}" is ${wordCount(ack)} words`);
      assert.ok((HANDOFF_ACKS as readonly string[]).includes(ack));
      assert.ok(STARTUP_PHRASES.includes(ack), `"${ack}" is not prewarmed in the phrase cache`);
    }
  }
  assert.equal(ackFor("query", false), "Let me check.");
  assert.equal(ackFor("correction", false), "Fixing that.");
  assert.equal(ackFor("ingest_and_query", true), "Saved. Now, your question.");
  assert.equal(ackFor("ingest_and_query", false), "Let me check.", "not saved: do not say Saved");
  assert.match(replyNote("ingest_and_query", true, "Saved. Now, your question."), /already saved.*Do not save it again/);
  assert.match(replyNote("query", false, "Let me check."), /do not repeat it/);
});

function turn(text: string, extra: Partial<TurnState> = {}): TurnState {
  return { turnId: "t-1", transcript: text, source: "text", history: [], pending: null, last: null, today: TODAY, now: CLOCK.now, ...extra };
}
function routerCall(t: TurnState, answers: Record<string, JevAnswer> | null): RouterCall {
  return { turnId: t.turnId, transcript: t.transcript, parsed: parseValues(t.transcript, CLOCK), answers, error: answers ? null : "timeout", model: null, ms: 10 };
}

const EXPENSES = SCHEMA.tables.find((t) => t.collectionKey === "expenses")!;
const SAVED: SavedRecord = { captureId: CAPTURE, recordId: "99999999-2222-4333-8444-555555555555", collectionId: EXPENSES.collectionId, data: { item: "lunch", amount: 12, category: "food" } };

test("correction seeding: the newest saved web entry becomes the session's last record", () => {
  const last = seedLast(SCHEMA, SAVED)!;
  assert.deepEqual(last, { recordId: SAVED.recordId, tableKey: tableKeyOf("expenses"), data: SAVED.data, turnId: `capture:${CAPTURE}` });
  assert.equal(seedLast(SCHEMA, { ...SAVED, collectionId: "00000000-0000-4000-8000-000000000000" }), null, "its table is gone");
  assert.equal(seedLast(SCHEMA, null), null);
});

test("the web's intent routes the correction, even when Jev fails: undo words undo, a value changes it", () => {
  const last = seedLast(SCHEMA, SAVED)!;
  const undo = turn("undo that", { last });
  const r1 = decideRoute({ call: forcedCall(routerCall(undo, null), "correction", undo.transcript), schema: SCHEMA, turn: undo, thresholds: T });
  assert.equal(r1.kind, "correct");
  assert.equal(r1.kind === "correct" && r1.action, "undo");
  assert.equal(r1.kind === "correct" && r1.say, UNDONE);

  const change = turn("no, it was 50", { last });
  const r2 = decideRoute({ call: forcedCall(routerCall(change, null), "correction", change.transcript), schema: SCHEMA, turn: change, thresholds: T });
  assert.equal(r2.kind === "correct" && r2.action, "change_value");
  assert.deepEqual(r2.kind === "correct" && r2.patch, { amount: 50 });

  // With Jev's answers, the web's intent replaces Jev's own (here Jev thought it was a new entry).
  const forced = forcedCall(routerCall(change, { intent: dist("ingest", 0.8), correction_kind: dist("change_value", 0.9) }), "correction", change.transcript);
  assert.equal(forced.answers!.intent.choice, "correction");
  assert.equal(forced.answers!.correction_kind.choice, "change_value", "Jev's correction kind is kept");
});

function fakeDeps(store: HandoffStore) {
  const events: string[] = [];
  let seeded: LastRecord | null | undefined;
  const deps: ReplyDeps = {
    store,
    tenantId: TENANT,
    userId: "u1",
    schema: () => SCHEMA,
    started: (r) => events.push(`started:${r.intent}`),
    speak: (line) => events.push(`say:${line}`),
    correct: async (text, last) => {
      seeded = last;
      events.push(`correct:${text}`);
    },
    answer: (text, note) => events.push(`answer:${text}|${note}`),
    plain: async (text) => {
      events.push(`plain:${text}`);
    },
  };
  return { deps, events, seeded: () => seeded };
}

test("a handed-off question: acknowledged first, then answered by the LLM, no Jev, no write", async () => {
  const store = fakeStore({ tenantId: TENANT, userId: "u1" });
  const f = fakeDeps(store);
  const res = await replyToCapture(f.deps, { captureId: CAPTURE, intent: "query", alreadySaved: false }, "how much did I spend today?");
  assert.deepEqual(res, { ok: true, route: "llm", ack: "Let me check." });
  assert.equal(f.events[0], "started:query");
  assert.equal(f.events[1], "say:Let me check.");
  assert.match(f.events[2], /^answer:how much did I spend today\?\|/);
  assert.equal(f.events.length, 3);
  assert.deepEqual(store.lookups, [`capture:${TENANT}`], "no last-record lookup for a question");
});

test("a handed-off correction: acknowledged, last seeded from the newest saved entry, then the correction route", async () => {
  const store = fakeStore({ tenantId: TENANT, userId: "u1" }, SAVED);
  const f = fakeDeps(store);
  const res = await replyToCapture(f.deps, { captureId: CAPTURE, intent: "correction", alreadySaved: false }, "no, it was 50");
  assert.deepEqual(res, { ok: true, route: "correct", ack: "Fixing that." });
  assert.deepEqual(f.events, ["started:correction", "say:Fixing that.", "correct:no, it was 50"]);
  assert.deepEqual(f.seeded(), seedLast(SCHEMA, SAVED));
  assert.deepEqual(store.lookups, [`capture:${TENANT}`, `last:${TENANT}:u1`]);
});

test("someone else's capture: refused before anything is said", async () => {
  const f = fakeDeps(fakeStore({ tenantId: TENANT, userId: "intruder" }));
  const res = await replyToCapture(f.deps, { captureId: CAPTURE, intent: "query", alreadySaved: false }, "how much?");
  assert.deepEqual(res, { ok: false, error: "Not your capture." });
  assert.deepEqual(f.events, []);
});

test("entry + question already saved: 'Saved. Now, your question.' and the LLM is told not to save again; no intent: the ordinary turn", async () => {
  const f = fakeDeps(fakeStore({ tenantId: TENANT, userId: "u1" }));
  await replyToCapture(f.deps, { captureId: CAPTURE, intent: "ingest_and_query", alreadySaved: true }, "lunch 12, how much today?");
  assert.equal(f.events[1], "say:Saved. Now, your question.");
  assert.match(f.events[2], /Do not save it again/);

  const g = fakeDeps(fakeStore({ tenantId: TENANT, userId: "u1" }));
  const res = await replyToCapture(g.deps, { captureId: CAPTURE, intent: null, alreadySaved: false }, "hmm");
  assert.equal(res.ok && res.route, "plain");
  assert.deepEqual(g.events, ["started:null", "say:Let me check.", "plain:hmm"]);
});

test("latency: a reply to a handed-off capture is timed as voice.capture_reply whatever its route", async () => {
  // The meter loads the DB client, which needs a URL to exist (it never connects here), as in latency.test.ts.
  process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
  const { ConversationMeter } = await import("../usage/meter");
  const { REQUEST_LABEL } = await import("@/admin-panel/costs/costs-format");
  assert.equal(ConversationMeter.turnKind("llm", true), "voice.capture_reply");
  assert.equal(ConversationMeter.turnKind("correct", true), "voice.capture_reply");
  assert.equal(ConversationMeter.turnKind("llm"), "voice.answer");
  assert.ok((REQUEST_KINDS as readonly string[]).includes("voice.capture_reply") && (REQUEST_KINDS as readonly string[]).includes("handoff.web"));
  assert.ok(REQUEST_LABEL["voice.capture_reply"] && REQUEST_LABEL["handoff.web"]);
});
