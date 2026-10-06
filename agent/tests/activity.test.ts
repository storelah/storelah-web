/**
 * The activity ring's rules (src/lib/audio/activity.ts) and the agent's activity sources: capture stage → activities,
 * the voice channel's view (agent.activity events, else lk.agent.state), the ring's choice between them, the agent's
 * ActivityTracker (concurrent activities, minimum hold, no duplicate events) and the LLM's thinking window. Pure: no
 * LiveKit, no database, no model.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { llm } from "@livekit/agents";
import {
  ACTIVITIES,
  ACTIVITY_LABEL,
  activityId,
  activityLabel,
  ActivityTracker,
  captureActivity,
  ringView,
  sortActivities,
  voiceActivity,
  type Activity,
  type CaptureLike,
  type TrackerTimers,
} from "@/lib/audio/activity";
import { activityEvent, during } from "../livekit/activity";
import { watchThinking } from "../llm/qwen-llm";

const query = { choice: "query" as const, probabilities: { query: 0.82, ingest: 0.14, other: 0.04 }, handoff: true };
const entry = { choice: "ingest" as const, probabilities: { ingest: 0.94, query: 0.06 }, handoff: false };

test("six wedges with distinct ids, at most six, labelled for screen readers", () => {
  assert.deepEqual([...ACTIVITIES], ["listening", "thinking", "reading", "saving", "replying", "fixing"]);
  assert.deepEqual(ACTIVITIES.map(activityId), [1, 2, 3, 4, 5, 6]);
  for (const a of ACTIVITIES) assert.ok(ACTIVITY_LABEL[a].length > 0);
  assert.deepEqual(sortActivities(["saving", "thinking", "nonsense", "thinking"]), ["thinking", "saving"]);
});

test("capture steps map to activities and say what the server is doing (stepView is the source of truth)", () => {
  const at = (c: Partial<CaptureLike>) => captureActivity({ state: "thinking", ...c });
  assert.deepEqual(captureActivity({ state: "sending" }), { active: ["thinking"], label: "Uploading" });
  assert.deepEqual(captureActivity({ state: "sending", kind: "text" }), { active: ["thinking"], label: "Sending" });
  assert.deepEqual(at({ stage: null }).active, ["thinking"]);
  assert.deepEqual(at({ stage: "transcribing" }), { active: ["thinking"], label: "Working out what you said" });
  assert.deepEqual(at({ stage: "understanding" }), { active: ["thinking"], label: "Understanding what you want" });
  assert.deepEqual(at({ stage: "deciding" }).label, "Understanding what you want", "an older job's name");
  assert.deepEqual(at({ stage: "filing", stageDetail: { table: "Expenses", app: "Money" } }), { active: ["thinking"], label: "Filing in Expenses" });
  assert.deepEqual(at({ stage: "extracting" }).active, ["saving"]);
  assert.deepEqual(at({ stage: "saving" }), { active: ["saving"], label: "Saving" });
  assert.deepEqual(at({ stage: "saving", stageDetail: { table: "Expenses" } }).label, "Saving to Expenses");
  assert.deepEqual(at({ stage: "handing_off" }), { active: ["thinking"], label: "Handing over to the assistant" });
  assert.deepEqual(at({ stage: "handed_off" }).active, ["thinking"]);
  // The intent asked for a hand-off before the row was final: on its way to the assistant, not being saved.
  assert.equal(at({ stage: "deciding", intent: query }).label, "Handing over to the assistant");
  // An entry plus a question still being saved shows Saving.
  assert.deepEqual(at({ stage: "saving", intent: { ...query, choice: "ingest_and_query" } }).active, ["saving"]);
  assert.deepEqual(captureActivity({ state: "filed", savedTo: "Expenses" }), { active: ["saving"], label: "Saved to Expenses", done: true });
  assert.deepEqual(captureActivity({ state: "filed" }).label, "Saved");
  assert.deepEqual(captureActivity({ state: "failed" }), { active: [], label: "Not saved", done: true });
});

test("centre line: the most telling activity wins, with its table", () => {
  assert.equal(activityLabel([]), "");
  assert.equal(activityLabel(["listening"]), "Listening");
  assert.equal(activityLabel(["thinking"]), "Thinking…");
  assert.equal(activityLabel(["thinking", "reading"], { reading: "Expenses" }), "Reading Expenses…");
  assert.equal(activityLabel(["thinking", "reading"]), "Reading your data…");
  assert.equal(activityLabel(["reading", "saving"], { saving: "Expenses" }), "Saving to Expenses");
  assert.equal(activityLabel(["saving", "fixing"]), "Fixing your entry…");
  assert.equal(activityLabel(["thinking", "replying"]), "Replying");
});

test("voice view: agent.activity events first, else lk.agent.state; the page's own speech is Replying", () => {
  const base = { connecting: false, agentJoined: true, agentState: null, event: null, browserSpeaking: false } as const;
  assert.deepEqual(voiceActivity({ ...base, connecting: true }), { active: ["thinking"], label: "Connecting…" });
  assert.deepEqual(voiceActivity({ ...base, agentJoined: false }).label, "Connecting…");
  // An older agent (no events): its state.
  assert.deepEqual(voiceActivity({ ...base, agentState: "thinking" }), { active: ["thinking"], label: "Thinking…" });
  assert.deepEqual(voiceActivity({ ...base, agentState: "speaking" }), { active: ["replying"], label: "Replying" });
  assert.deepEqual(voiceActivity({ ...base, agentState: "listening" }), { active: [], label: "" });
  // Events win over the state, unknown names are dropped, order is the wedge order.
  assert.deepEqual(voiceActivity({ ...base, agentState: "speaking", event: { active: ["reading", "bogus", "thinking"], label: "Reading Expenses…" } }), {
    active: ["thinking", "reading"],
    label: "Reading Expenses…",
  });
  // Browser voice: the agent is already "listening" (text sent), the page is still speaking.
  assert.deepEqual(voiceActivity({ ...base, event: { active: [], label: "" }, browserSpeaking: true }), { active: ["replying"], label: "Replying" });
});

test("ring: Listening while recording; the voice agent during a hand-off (merged with a save); else the capture", () => {
  assert.equal(ringView({ recording: false, capture: null, voice: null }), null);
  assert.deepEqual(ringView({ recording: true, capture: { state: "thinking", stage: "deciding" }, voice: null }), { active: ["listening"], label: "Listening", caption: null });
  const saving = ringView({ recording: false, capture: { state: "thinking", stage: "saving", intent: entry }, voice: null });
  assert.deepEqual(saving, { active: ["saving"], label: "Saving", caption: "Entry 94% · Question 6%" });
  const filed = ringView({ recording: false, capture: { state: "filed", savedTo: "Expenses", intent: entry }, voice: null });
  assert.equal(filed?.done, true);
  assert.equal(filed?.label, "Saved to Expenses");
  // Hand-off: the agent's activity and the intent split.
  const reply = ringView({ recording: false, capture: { state: "handed_off", intent: query }, voice: { active: ["thinking", "reading"], label: "Reading Expenses…" } });
  assert.deepEqual(reply, { active: ["thinking", "reading"], label: "Reading Expenses…", caption: "Question 82% · Entry 14%" });
  // Entry + question: the pipeline still saving while the channel connects → Thinking + Saving, the save's line.
  const both = ringView({
    recording: false,
    capture: { state: "thinking", stage: "saving", intent: { ...query, choice: "ingest_and_query" } },
    voice: { active: ["thinking"], label: "Connecting…" },
  });
  assert.deepEqual(both?.active, ["thinking", "saving"]);
  assert.equal(both?.label, "Saving");
});

/** Manual clock and timers for the tracker. */
function fakeTimers() {
  let now = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  let seq = 0;
  const timers: TrackerTimers = {
    now: () => now,
    setTimeout: (fn, ms) => {
      seq += 1;
      pending.set(seq, { at: now + ms, fn });
      return seq;
    },
    clearTimeout: (t) => void pending.delete(t as number),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...pending].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at <= now && pending.has(id)) {
        pending.delete(id);
        t.fn();
      }
    }
  };
  return { timers, advance, pending };
}

function tracked() {
  const { timers, advance, pending } = fakeTimers();
  const seen: { active: Activity[]; label: string }[] = [];
  const tracker = new ActivityTracker((active, label) => seen.push({ active, label }), { minHoldMs: 250, timers });
  return { tracker, seen, advance, pending };
}

test("tracker: concurrent activities are all on (LLM thinking while a tool reads → Thinking + Reading)", () => {
  const { tracker, seen, advance } = tracked();
  const think = tracker.begin("thinking");
  advance(300);
  const read = tracker.begin("reading", "Expenses");
  assert.deepEqual(tracker.active, ["thinking", "reading"]);
  assert.equal(tracker.label, "Reading Expenses…");
  advance(300);
  read();
  think();
  assert.deepEqual(tracker.active, []);
  assert.deepEqual(
    seen.map((s) => s.active.join("+")),
    ["thinking", "thinking+reading", "thinking", ""],
  );
});

test("tracker: a short activity is held ≥ 250 ms (no flicker), and restarting it meanwhile carries on", () => {
  const { tracker, seen, advance, pending } = tracked();
  const end = tracker.begin("reading");
  advance(20);
  end();
  assert.deepEqual(tracker.active, ["reading"], "still shown after a 20 ms read");
  advance(200);
  assert.deepEqual(tracker.active, ["reading"]);
  advance(30);
  assert.deepEqual(tracker.active, []);
  assert.equal(seen.length, 2);
  // Ended, then begun again inside the hold: one continuous activity, no off/on events.
  const a = tracker.begin("saving");
  advance(50);
  a();
  advance(100);
  const b = tracker.begin("saving");
  assert.equal(pending.size, 0, "the pending removal was cancelled");
  advance(1000);
  b();
  assert.deepEqual(tracker.active, []);
  assert.deepEqual(
    seen.slice(2).map((s) => s.active.join("+")),
    ["saving", ""],
  );
});

test("tracker: nested begins of one activity end with the last; ends are idempotent; no duplicate events", () => {
  const { tracker, seen, advance } = tracked();
  const one = tracker.begin("thinking");
  const two = tracker.begin("thinking");
  advance(400);
  one();
  one();
  assert.deepEqual(tracker.active, ["thinking"]);
  two();
  assert.deepEqual(tracker.active, []);
  assert.deepEqual(
    seen.map((s) => s.active.join("+")),
    ["thinking", ""],
  );
});

test("tracker: level-triggered set() for the agent's state; dispose stops reporting", () => {
  const { tracker, seen, advance } = tracked();
  tracker.set("replying", true);
  tracker.set("replying", true);
  advance(500);
  tracker.set("replying", false);
  tracker.set("replying", false);
  assert.deepEqual(
    seen.map((s) => s.label),
    ["Replying", ""],
  );
  tracker.begin("thinking");
  tracker.dispose();
  tracker.begin("saving");
  assert.equal(seen.length, 3);
});

test("during(): runs as the activity and ends it on failure too; no tracker runs the work plainly", async () => {
  const { tracker, advance } = tracked();
  const result = await during(tracker, "saving", async () => {
    assert.deepEqual(tracker.active, ["saving"]);
    return 7;
  });
  assert.equal(result, 7);
  advance(300);
  assert.deepEqual(tracker.active, []);
  await assert.rejects(during(tracker, "reading", async () => Promise.reject(new Error("db down"))));
  advance(300);
  assert.deepEqual(tracker.active, []);
  assert.equal(await during(null, "reading", async () => "plain"), "plain");
  const e = activityEvent(["thinking", "reading"], "Reading Expenses…", new Date(0));
  assert.deepEqual(e, { active: ["thinking", "reading"], label: "Reading Expenses…", at: "1970-01-01T00:00:00.000Z" });
});

test("LLM thinking ends at the first content or tool-call chunk, at the end, or when closed early", async () => {
  type Chunk = { delta?: { content?: string; toolCalls?: unknown[] } };
  const fake = (chunks: Chunk[]) => {
    let i = 0;
    return {
      next: async () => (i < chunks.length ? { done: false, value: chunks[i++] } : { done: true, value: undefined }),
      close: () => {},
    } as unknown as llm.LLMStream;
  };
  let ended = 0;
  const s1 = fake([{ delta: {} }, { delta: { content: "Hi" } }, { delta: { content: "!" } }]);
  watchThinking(s1, () => (ended += 1));
  await s1.next();
  assert.equal(ended, 0, "an empty chunk is still thinking");
  await s1.next();
  assert.equal(ended, 1);
  const s2 = fake([{ delta: { toolCalls: [{}] } }]);
  let toolEnded = false;
  watchThinking(s2, () => (toolEnded = true));
  await s2.next();
  assert.equal(toolEnded, true);
  const s3 = fake([]);
  let closed = false;
  watchThinking(s3, () => (closed = true));
  s3.close();
  assert.equal(closed, true);
});
