/**
 * Push-to-talk in the capture-reply channel: the session's turn handling per dispatch purpose (manual turns vs the turn
 * detector), the hold (start interrupts and clears, end commits; both idempotent), the RPC methods (identity, readiness,
 * no payload), the echo rule during a hold, and the activity lines. No LiveKit server, no models.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { initializeLogger, voice } from "@livekit/agents";
import { RpcError, type RpcInvocationData } from "@livekit/rtc-node";
import { ActivityTracker, type Activity } from "@/lib/audio/activity";
import { RPC, type RpcResponse } from "../contracts";
import { ACTIVITY_LINE } from "../livekit/activity";
import { Readiness } from "../livekit/readiness";
import { method, TurnPayload, turnEndHandler, turnStartHandler } from "../livekit/rpc-method";
import { fromSession, isPushToTalk, PushToTalk, sessionTurnHandling, type PttSession } from "../session/push-to-talk";
import { EchoGuard } from "../session/turn-filter";

initializeLogger({ pretty: false, level: "fatal" });

const USER = "user-1";
const CFG = { interruption: { minDurationMs: 500, minWords: 0, falseInterruptionTimeoutMs: 2000 } };

/** A session that records what push-to-talk asked of it. */
function fakeSession(opts: { interruptThrows?: boolean } = {}) {
  const calls: string[] = [];
  const s: PttSession = {
    interrupt: () => {
      calls.push("interrupt");
      if (opts.interruptThrows) throw new Error("This generation handle does not allow interruptions");
    },
    clearUserTurn: () => calls.push("clear"),
    setAudioEnabled: (on) => calls.push(on ? "audio:on" : "audio:off"),
    commitUserTurn: () => calls.push("commit"),
  };
  return { s, calls };
}

// ---------- Turn handling per purpose ----------

test("turn handling: capture_reply is manual (push-to-talk), voice keeps the turn detector", () => {
  let built = 0;
  const detector = () => {
    built += 1;
    return "turn-detector" as const;
  };
  const ptt = sessionTurnHandling("capture_reply", CFG, detector);
  assert.equal(ptt.turnDetection, "manual");
  assert.equal(built, 0, "no turn detector is built for a push-to-talk session");
  assert.equal(sessionTurnHandling("voice", CFG, detector).turnDetection, "turn-detector");
  assert.equal(sessionTurnHandling(undefined, CFG, detector).turnDetection, "turn-detector", "older tokens: voice");
  // Both keep the interruption policy and preemptive generation.
  assert.equal(ptt.interruption.mode, "vad");
  assert.equal(ptt.preemptiveGeneration.enabled, true);
  assert.equal(isPushToTalk("capture_reply"), true);
  assert.equal(isPushToTalk("voice"), false);
  assert.equal(isPushToTalk(undefined), false);
});

test("turn handling: a real AgentSession takes manual turns for capture_reply and VAD turns for voice", async () => {
  const manual = new voice.AgentSession({ vad: null, turnHandling: sessionTurnHandling("capture_reply", CFG, () => "vad" as const) });
  const vad = new voice.AgentSession({ vad: null, turnHandling: sessionTurnHandling("voice", CFG, () => "vad" as const) });
  try {
    assert.equal(manual.turnDetection, "manual");
    assert.equal(vad.turnDetection, "vad");
    // Input audio can be switched off before the session starts (push-to-talk's init) and on again for a hold.
    const ptt = new PushToTalk(fromSession(manual));
    ptt.init();
    assert.equal(manual.input.audioEnabled, false);
  } finally {
    await manual.close().catch(() => {});
    await vad.close().catch(() => {});
  }
});

// ---------- The hold ----------

test("push-to-talk: init turns the input off; start interrupts, clears the partial turn, then listens", () => {
  const { s, calls } = fakeSession();
  const ptt = new PushToTalk(s);
  ptt.init();
  assert.deepEqual(calls, ["audio:off"]);
  calls.length = 0;
  assert.deepEqual(ptt.start(), { started: true });
  assert.deepEqual(calls, ["interrupt", "clear", "audio:on"], "the agent stops before anything is heard");
  assert.equal(ptt.held, true);
});

test("push-to-talk: a repeated start keeps the hold (interrupts again, never clears what was said)", () => {
  const { s, calls } = fakeSession();
  const ptt = new PushToTalk(s);
  ptt.start();
  calls.length = 0;
  assert.deepEqual(ptt.start(), { started: false });
  assert.deepEqual(calls, ["interrupt"]);
});

test("push-to-talk: end stops listening, then commits; a second end (or one with no hold) does nothing", () => {
  const { s, calls } = fakeSession();
  const ptt = new PushToTalk(s);
  assert.deepEqual(ptt.end(), { committed: false });
  assert.deepEqual(calls, []);
  ptt.start();
  calls.length = 0;
  assert.deepEqual(ptt.end(), { committed: true });
  assert.deepEqual(calls, ["audio:off", "commit"]);
  assert.equal(ptt.held, false);
  calls.length = 0;
  assert.deepEqual(ptt.end(), { committed: false });
  assert.deepEqual(calls, []);
});

test("push-to-talk: a speech that refuses interruption does not stop the hold", () => {
  const { s, calls } = fakeSession({ interruptThrows: true });
  const logs: string[] = [];
  const ptt = new PushToTalk(s, { log: (l) => logs.push(l) });
  assert.deepEqual(ptt.start(), { started: true });
  assert.deepEqual(calls, ["interrupt", "clear", "audio:on"]);
  assert.match(logs[0], /interrupt failed/);
});

test("push-to-talk: the hold is reported to the echo rule", () => {
  const { s } = fakeSession();
  const holds: boolean[] = [];
  const ptt = new PushToTalk(s, { hold: (on) => holds.push(on) });
  ptt.start();
  ptt.start();
  ptt.end();
  assert.deepEqual(holds, [true, false]);
});

test("fromSession: the commit pushes silence through the STT (audioDetached) when the activity is there", () => {
  const seen: unknown[] = [];
  let interrupted = 0;
  let cleared = 0;
  let enabled: boolean | null = null;
  const session = {
    interrupt: () => {
      interrupted += 1;
      return { await: Promise.resolve() };
    },
    clearUserTurn: () => (cleared += 1),
    commitUserTurn: () => seen.push("session.commitUserTurn"),
    input: { setAudioEnabled: (on: boolean) => (enabled = on) },
    _activity: { commitUserTurn: (o: unknown) => seen.push(o) },
  } as unknown as voice.AgentSession;
  const s = fromSession(session);
  s.interrupt();
  s.clearUserTurn();
  s.setAudioEnabled(true);
  s.commitUserTurn();
  assert.equal(interrupted, 1);
  assert.equal(cleared, 1);
  assert.equal(enabled, true);
  assert.deepEqual(seen, [{ audioDetached: true, throwIfNotReady: false }]);
  // No activity (not started): the session's own commit.
  const own: string[] = [];
  const bare = { ...session, _activity: undefined, commitUserTurn: () => own.push("session.commitUserTurn") } as unknown as voice.AgentSession;
  fromSession(bare).commitUserTurn();
  assert.deepEqual(own, ["session.commitUserTurn"]);
});

// ---------- RPC ----------

const inv = (payload: string, over: Partial<RpcInvocationData> = {}): RpcInvocationData => ({
  requestId: "r1",
  callerIdentity: USER,
  payload,
  responseTimeout: 15_000,
  method: RPC.turnStart,
  ...over,
});
const allowed = () => new Set([USER]);

function pttDeps() {
  const { s, calls } = fakeSession();
  return { deps: { ptt: new PushToTalk(s) }, calls };
}

test("rpc: the push-to-talk names", () => {
  assert.equal(RPC.turnStart, "voice.turn_start");
  assert.equal(RPC.turnEnd, "voice.turn_end");
});

test("rpc: turn_start / turn_end take no payload, answer ok, and are idempotent", async () => {
  const { deps, calls } = pttDeps();
  const ready = new Readiness<typeof deps>();
  ready.resolve(deps);
  const start = method(ready, allowed, TurnPayload, turnStartHandler());
  const end = method(ready, allowed, TurnPayload, turnEndHandler());
  const ok = JSON.stringify({ ok: true } satisfies RpcResponse);
  assert.equal(await start(inv("")), ok);
  assert.equal(await start(inv("{}")), ok, "a retried start");
  assert.equal(await end(inv("", { method: RPC.turnEnd })), ok);
  assert.equal(await end(inv("{}", { method: RPC.turnEnd })), ok, "a retried end");
  assert.deepEqual(calls, ["interrupt", "clear", "audio:on", "interrupt", "audio:off", "commit"]);
});

test("rpc: turn_start from another participant is refused before anything runs", async () => {
  const { deps, calls } = pttDeps();
  const ready = new Readiness<typeof deps>();
  ready.resolve(deps);
  const start = method(ready, allowed, TurnPayload, turnStartHandler());
  await assert.rejects(start(inv("", { callerIdentity: "someone-else" })), (e: unknown) => e instanceof RpcError && e.code === 403);
  assert.deepEqual(calls, []);
});

test("rpc: a turn_start that arrives before the session waits for it, then runs", async () => {
  const { deps, calls } = pttDeps();
  const ready = new Readiness<typeof deps>();
  const start = method(ready, allowed, TurnPayload, turnStartHandler());
  const pending = start(inv(""));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls, [], "nothing runs before the session is ready");
  ready.resolve(deps);
  assert.equal(await pending, JSON.stringify({ ok: true }));
  assert.deepEqual(calls, ["interrupt", "clear", "audio:on"]);
});

test("rpc: a session with VAD turns (the /voice page) answers that it is not push-to-talk", async () => {
  const ready = new Readiness<{ ptt: null }>();
  ready.resolve({ ptt: null });
  const res = JSON.parse(await method(ready, allowed, TurnPayload, turnEndHandler())(inv(""))) as RpcResponse;
  assert.equal(res.ok, false);
});

// ---------- The echo rule during a hold ----------

test("echo rule: speech heard during a hold, up to the turn being taken, is the user's", () => {
  let now = 10_000;
  const g = new EchoGuard({ windowMs: 800, minOverlap: 0.6 }, () => now);
  g.agentSpeaking(true);
  now += 1000;
  g.userSpeaking();
  assert.equal(g.overlapAt(), "during", "without a hold, speech over the agent may be its echo");
  g.hold(true);
  assert.equal(g.overlapAt(), "none");
  g.agentSpeaking(false);
  now += 100;
  g.hold(false);
  assert.equal(g.turnOverlap(), "none", "released, the turn is still the held one");
  g.turnTaken();
  assert.equal(g.holding, false);
  assert.equal(g.overlapAt(now), "after", "after the turn the usual rule is back");
});

// ---------- Activity lines ----------

test("activity: the lines name the work (hearing, understanding, reading, saving, replying)", async () => {
  const seen: string[] = [];
  const timers = { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} };
  const t = new ActivityTracker((_a: Activity[], label) => seen.push(label), { minHoldMs: 0, timers });
  const { s } = fakeSession();
  const ptt = new PushToTalk(s, { activity: t });
  ptt.start();
  ptt.end();
  assert.equal(t.label, ACTIVITY_LINE.hearing);
  assert.equal(t.label, "Working out what you said");
  ptt.committed();
  assert.equal(t.label, "");
  await t.during("thinking", async () => assert.equal(t.label, "Understanding what you want"), ACTIVITY_LINE.understanding);
  await t.during("reading", async () => assert.equal(t.label, "Reading Expenses…"), "Expenses");
  await t.during("saving", async () => assert.equal(t.label, "Saving to Expenses"), "Expenses");
  t.set("replying", true);
  assert.equal(t.label, "Replying");
  t.set("replying", false);
  ptt.dispose();
  assert.ok(seen.includes("Working out what you said"));
});
