/**
 * Echo and noise handling (2026-10-06): the ASR's leaked vocabulary hint is stripped, the agent's own echo and filler
 * fragments are dropped before any Jev/LLM/TTS work, real answers still pass, clarifications are only logged for
 * plausible entries, the interruption policy needs real speech, and the LLM no longer says it can't save. No network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { initializeLogger, stt } from "@livekit/agents";
import { AudioFrame } from "@livekit/rtc-node";
import type { WebSocket } from "ws";
import { isFillerOnly, stripVocabularyEcho } from "@/lib/ingest/vocab-echo";
import { agentConfig, buildInterruption, vadOptions } from "../config";
import type { Route, RouterCall } from "../contracts";
import { buildInstructions } from "../llm/instructions";
import { classifyHeard, EchoGuard, plausibleEntry, type HeardContext } from "../session/turn-filter";
import { QwenRealtimeSTT } from "../speech/qwen-stt";
import { SCHEMA } from "./fixtures/schema";

initializeLogger({ pretty: false, level: "fatal" });

/** The 17:48 capture's vocabulary: the user's app and table names, in the order the agent sent them. */
const VOCAB = [
  "Car Maintenance Log",
  "Maintenance Logs",
  "Daily Spending Tracker",
  "Expenses",
  "Savings Goals Tracker",
  "Savings Goals",
  "Smoke finance",
  "Savings Jars",
  "Spending",
  "Gym",
  "Workouts",
  "Freelance Invoice Tracker",
  "Invoices",
  "Daily Spending & Income Log",
  "Deposits",
  "Income",
  "Daily Summary",
];
const LEAKED = VOCAB.join(", ");
const HEARD_1748 = `${LEAKED}. Uh, cafe. I just spent five ringgit cafe at um. At the McDonald's.`;

// ---- stripVocabularyEcho ----------------------------------------------------------------------

test("vocab echo: the 17:48 transcript keeps only what follows the leaked list", () => {
  assert.equal(stripVocabularyEcho(HEARD_1748, VOCAB), "Uh, cafe. I just spent five ringgit cafe at um. At the McDonald's.");
});

test("vocab echo: a transcript that is only the vocabulary is nothing heard", () => {
  assert.equal(stripVocabularyEcho(`${LEAKED}.`, VOCAB), "");
  assert.equal(stripVocabularyEcho(`${LEAKED}. Uh. Um.`, VOCAB), "");
});

test("vocab echo: any order, any case and punctuation, joiners, and the leaked lead-in", () => {
  assert.equal(stripVocabularyEcho("gym; INCOME and Savings Jars — lunch 12 ringgit", VOCAB), "lunch 12 ringgit");
  assert.equal(stripVocabularyEcho("Names the speaker may say: Expenses, Gym, Workouts.", VOCAB), "");
});

test("vocab echo: one or two names in a sentence are left alone", () => {
  for (const s of ["Move it to Expenses", "Gym and Workouts both", "Expenses 40 ringgit lunch"]) assert.equal(stripVocabularyEcho(s, VOCAB), s);
  assert.equal(stripVocabularyEcho("Lunch 12 ringgit", []), "Lunch 12 ringgit");
});

test("filler-only: hesitations and function words, never a number", () => {
  for (const s of ["Like.", "If.", "It.", "Uh.", "Um, like", ""]) assert.ok(isFillerOnly(s), s);
  for (const s of ["yes", "12", "lunch", "undo"]) assert.ok(!isFillerOnly(s), s);
});

// ---- classifyHeard ----------------------------------------------------------------------------

const ctx = (over: Partial<HeardContext> = {}): HeardContext => ({ vocabulary: VOCAB, pending: false, parsedCount: 0, overlap: "none", agentText: "", minOverlap: 0.6, ...over });
const ASKED = "Expenses in Daily Spending & Income Log or Daily Spending Tracker?";

test("filter: the agent's own words heard while it speaks are echo", () => {
  const v = classifyHeard("Daily Spending and Income Log or Daily Spending Tracker", ctx({ overlap: "during", agentText: ASKED }));
  assert.deepEqual(v, { drop: true, reason: "echo" });
  assert.deepEqual(classifyHeard("I can't save entries", ctx({ overlap: "after", agentText: "I can't save entries." })), { drop: true, reason: "echo" });
});

test("filter: the same words long after the agent stopped are a turn", () => {
  assert.equal(classifyHeard("Daily Spending Tracker", ctx({ overlap: "none", agentText: ASKED })).drop, false);
});

test("filter: an answer right after a question is kept even though it repeats the question's words", () => {
  for (const s of ["Daily Spending Tracker", "Expenses", "the first one", "yes"]) {
    assert.equal(classifyHeard(s, ctx({ overlap: "after", pending: true, agentText: ASKED })).drop, false, s);
  }
});

test("filter: keeps yes / no / the first one / undo / lunch 12 ringgit / table names", () => {
  for (const s of ["yes", "No.", "the first one", "undo", "lunch 12 ringgit", "Expenses", "Gym", "Daily Spending Tracker", "how much?"]) {
    for (const overlap of ["none", "after"] as const) {
      const parsedCount = /\d/.test(s) ? 1 : 0;
      assert.equal(classifyHeard(s, ctx({ overlap, parsedCount, pending: true })).drop, false, `${s} (${overlap})`);
    }
    assert.equal(classifyHeard(s, ctx({ overlap: "none" })).drop, false, s);
  }
});

test("filter: drops Like. / If. / It. / Uh. whenever they are heard", () => {
  for (const s of ["Like.", "If.", "It.", "Uh."]) {
    for (const overlap of ["none", "after", "during"] as const) {
      assert.deepEqual(classifyHeard(s, ctx({ overlap, pending: overlap === "none" })), { drop: true, reason: "filler" }, `${s} (${overlap})`);
    }
  }
});

test("filter: a short meaningless fragment over the agent is noise; alone, or answering after it, it is kept", () => {
  assert.deepEqual(classifyHeard("Okay then", ctx({ overlap: "during" })).drop, false); // "okay" is an answer word
  assert.deepEqual(classifyHeard("Purple cat", ctx({ overlap: "during" })), { drop: true, reason: "noise" });
  assert.equal(classifyHeard("Coffee", ctx({ overlap: "after", pending: true })).drop, false);
  assert.equal(classifyHeard("Coffee", ctx({ overlap: "none" })).drop, false);
});

test("filter: the leaked vocabulary alone is dropped as vocabulary; with speech after it, the rest is the turn", () => {
  assert.deepEqual(classifyHeard(`${LEAKED}.`, ctx()), { drop: true, reason: "vocabulary" });
  assert.deepEqual(classifyHeard(HEARD_1748, ctx({ parsedCount: 1 })), { drop: false, text: "Uh, cafe. I just spent five ringgit cafe at um. At the McDonald's." });
});

// ---- EchoGuard timing -------------------------------------------------------------------------

test("echo guard: during the agent's speech, within the window after it, then none", () => {
  let now = 1_000;
  const g = new EchoGuard({ windowMs: 800, minOverlap: 0.6 }, () => now);
  const append = g.agentLine();
  append("Which one? ");
  g.agentSpeaking(true);
  now = 1_500;
  g.userSpeaking();
  assert.equal(g.overlapAt(), "during");
  now = 2_000;
  g.agentSpeaking(false);
  assert.equal(g.overlapAt(), "during"); // began at 1.5 s, while it spoke
  now = 2_500;
  g.userSpeaking();
  assert.equal(g.overlapAt(), "after");
  now = 3_000;
  g.userSpeaking();
  assert.equal(g.overlapAt(), "none");
  assert.match(g.agentText, /Which one\?/);
  // The turn's overlap is its first speech start.
  g.turnTaken();
  now = 3_100;
  g.agentSpeaking(true);
  g.userSpeaking();
  now = 3_400;
  g.userSpeaking();
  assert.equal(g.turnOverlap(), "during");
});

// ---- the STT: vocabulary echo and the filter, end to end with a fake socket --------------------

class FakeWs extends EventEmitter {
  readyState = 1;
  sent: { type: string; session?: { input_audio_transcription?: { corpus?: { text?: string } } } }[] = [];
  send(data: string) {
    const ev = JSON.parse(data) as { type: string };
    this.sent.push(ev);
    if (ev.type === "session.update") setImmediate(() => this.serverSend({ type: "session.updated" }));
    if (ev.type === "session.finish") setImmediate(() => this.serverSend({ type: "session.finished" }));
  }
  serverSend(ev: Record<string, unknown>) {
    this.emit("message", Buffer.from(JSON.stringify(ev)));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit("close", 1000, Buffer.from(""));
  }
}

async function until(cond: () => boolean, what: string) {
  for (let i = 0; i < 2_000 && !cond(); i++) await sleep(1);
  assert.ok(cond(), `timed out waiting for ${what}`);
}

test("stt: corpus is one capped sentence; a vocabulary-only final is not emitted, a mixed one is stripped, the filter can drop", async () => {
  const ws = new FakeWs();
  const sttImpl = new QwenRealtimeSTT({ apiKey: "test", baseUrl: "https://example.invalid", model: "qwen3-asr-flash-realtime", vocabulary: VOCAB, vocabularyMaxChars: 120, connect: async () => ws as unknown as WebSocket });
  const corpus = sttImpl._corpusText()!;
  assert.match(corpus, /^Names the speaker may say: Car Maintenance Log, .*\.$/);
  assert.ok(corpus.length <= 120, `${corpus.length} chars`);
  const echoes: [string, string][] = [];
  sttImpl.onVocabularyEcho = (heard, kept) => echoes.push([heard, kept]);
  sttImpl.transcriptFilter = (text) => (text === "Like." ? null : text);
  const stream = sttImpl.stream();
  const events: stt.SpeechEvent[] = [];
  const reading = (async () => {
    for await (const ev of stream) events.push(ev);
  })();
  await until(() => ws.sent.some((e) => e.type === "session.update"), "the session to open");
  assert.equal(ws.sent.find((e) => e.type === "session.update")?.session?.input_audio_transcription?.corpus?.text, corpus);
  stream.pushFrame(new AudioFrame(new Int16Array(160), 16_000, 1, 160));
  await sleep(30);
  const say = (id: string, transcript: string) => {
    ws.serverSend({ type: "input_audio_buffer.speech_started", item_id: id, audio_start_ms: 0 });
    ws.serverSend({ type: "conversation.item.input_audio_transcription.text", item_id: id, text: transcript.slice(0, 10), stash: "" });
    ws.serverSend({ type: "conversation.item.input_audio_transcription.completed", item_id: id, transcript });
  };
  say("a", `${LEAKED}.`);
  say("b", HEARD_1748);
  say("c", "Like.");
  say("d", "lunch 12 ringgit");
  const finals = () => events.filter((e) => e.type === stt.SpeechEventType.FINAL_TRANSCRIPT).map((e) => e.alternatives![0]!.text);
  await until(() => finals().length === 2, "two finals");
  stream.endInput();
  await reading;
  assert.deepEqual(finals(), ["Uh, cafe. I just spent five ringgit cafe at um. At the McDonald's.", "lunch 12 ringgit"]);
  assert.equal(echoes.length, 2);
  assert.equal(echoes[0]![1], "");
  // Interims of a dropped final are cleared, so the framework has no stale interim text to commit.
  const interims = events.filter((e) => e.type === stt.SpeechEventType.INTERIM_TRANSCRIPT).map((e) => e.alternatives![0]!.text);
  assert.ok(interims.includes(""), "an empty interim clears the dropped one");
  await sttImpl.close();
});

// ---- clarifications only for plausible entries ------------------------------------------------

function clarify(turnId: string, p: number): Extract<Route, { kind: "clarify" }> {
  return {
    kind: "clarify",
    reason: "close_call",
    pending: { turnId, transcript: "", tableKey: null, candidateKeys: [], data: {}, missing: [], question: "Which one?", createdAt: 0 },
    alternatives: [{ table: "Expenses", tableKey: "expenses", probability: p }],
    alsoAnswer: false,
    say: "Which one?",
  };
}
const call = (candidates: number): Pick<RouterCall, "parsed"> => ({
  parsed: { candidates: Array.from({ length: candidates }, () => ({ role: "amount", value: 5, text: "5", key: "a" })) as unknown as RouterCall["parsed"]["candidates"], looksLikeIngest: true },
});

test("clarify: logged only with a parsed value, a confident table, or the open question asked again", () => {
  assert.equal(plausibleEntry(call(0), clarify("v2", 0.4), null, 0.6), false);
  assert.equal(plausibleEntry(call(1), clarify("v2", 0.4), null, 0.6), true);
  assert.equal(plausibleEntry(call(0), clarify("v2", 0.7), null, 0.6), true);
  assert.equal(plausibleEntry(call(0), clarify("v1", 0.1), "v1", 0.6), true);
});

// ---- session config ---------------------------------------------------------------------------

test("interruption needs real speech: 700 ms and 2 words by default, false interruptions resume", () => {
  const cfg = agentConfig();
  assert.deepEqual(buildInterruption(cfg), { mode: "vad", minDuration: 700, minWords: 2, falseInterruptionTimeout: 2000, resumeFalseInterruption: true });
  assert.deepEqual(vadOptions(cfg), { activationThreshold: 0.6, minSpeechDuration: 250 });
  assert.deepEqual(cfg.turnFilter, { enabled: true, windowMs: 800, minOverlap: 0.6 });
  assert.equal(cfg.sttVocabularyMaxChars, 400);
});

test("instructions: the LLM never says it can't save, and never sends the user to buttons", () => {
  const prompt = buildInstructions(SCHEMA, "Asia/Kuala_Lumpur");
  assert.doesNotMatch(prompt, /can['’]?t save|cannot save|can not save/i);
  assert.doesNotMatch(prompt, /buttons? on screen|tap the/i);
  assert.match(prompt, /lunch 12 ringgit/);
});
