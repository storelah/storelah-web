/**
 * The record button's hand-off rules (src/lib/audio/handoff.ts): which captures go to the voice agent, that they go
 * at once with nothing to pick (handoffPlan), the intent caption, and the voice channel's idle limit. Pure functions:
 * no React, no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { handoffPlan, idleExpired, shares, topTwoCaption, VOICE_IDLE_MS, wantsHandoff, type IntentLike } from "@/lib/audio/handoff";

const intent = (choice: IntentLike["choice"], probabilities: IntentLike["probabilities"], handoff = true) => ({ choice, probabilities, confidence: 0.8, handoff });

test("only a capture whose intent asks for a hand-off goes to the voice agent", () => {
  assert.equal(wantsHandoff(null), false);
  assert.equal(wantsHandoff(undefined), false);
  assert.equal(wantsHandoff(intent("ingest", { ingest: 1 }, false)), false);
  assert.equal(wantsHandoff(intent("query", { query: 0.9, ingest: 0.1 })), true);
  assert.deepEqual(handoffPlan(intent("ingest", { ingest: 1 }, false), "processing"), { voice: false, waitForFinal: false, alreadySaved: false });
  assert.deepEqual(handoffPlan(null, "handed_off"), { voice: false, waitForFinal: false, alreadySaved: false });
});

test("a hand-off opens the voice channel immediately: no countdown, no choice", () => {
  for (const choice of ["query", "correction", "other"] as const) {
    // Still processing (the intent arrives before the row is final) or already handed off: sent at once, nothing saved.
    assert.deepEqual(handoffPlan(intent(choice, { [choice]: 1 }), "processing"), { voice: true, waitForFinal: false, alreadySaved: false }, choice);
    assert.deepEqual(handoffPlan(intent(choice, { [choice]: 1 }), "handed_off"), { voice: true, waitForFinal: false, alreadySaved: false }, choice);
  }
});

test("an entry plus a question: the channel opens now, the capture is sent once the save is known", () => {
  const iq = intent("ingest_and_query", { ingest_and_query: 0.7, ingest: 0.3 });
  assert.deepEqual(handoffPlan(iq, "processing"), { voice: true, waitForFinal: true, alreadySaved: false });
  assert.deepEqual(handoffPlan(iq, "saved"), { voice: true, waitForFinal: false, alreadySaved: true });
  assert.deepEqual(handoffPlan(iq, "confirmed"), { voice: true, waitForFinal: false, alreadySaved: true });
  // Held for confirmation: not saved, and not force-saved either (it is confirmed in Logs).
  assert.deepEqual(handoffPlan(iq, "needs_confirmation"), { voice: true, waitForFinal: false, alreadySaved: false });
});

test("shares are normalised, in the fixed intent order, and drop zero or junk values", () => {
  const s = shares({ query: 0.6, ingest: 0.2, other: 0, correction: Number.NaN });
  assert.deepEqual(
    s.map((x) => x.key),
    ["ingest", "query"],
  );
  assert.ok(Math.abs(s.reduce((t, x) => t + x.share, 0) - 1) < 1e-9);
  assert.ok(Math.abs(s[1].share - 0.75) < 1e-9);
  assert.deepEqual(shares({}), []);
});

test("caption names the two likeliest intents, largest first", () => {
  assert.equal(topTwoCaption({ ingest: 0.14, query: 0.82, other: 0.04 }), "Question 82% · Entry 14%");
  assert.equal(topTwoCaption({ ingest_and_query: 0.5, ingest: 0.5 }), "Entry 50% · Entry + question 50%");
  assert.equal(topTwoCaption({ correction: 1 }), "Correction 100%");
  assert.equal(topTwoCaption({}), "");
});

test("the voice channel ends after the idle limit", () => {
  assert.equal(idleExpired(0, VOICE_IDLE_MS - 1), false);
  assert.equal(idleExpired(0, VOICE_IDLE_MS), true);
  assert.equal(idleExpired(10, 20, 10), true);
});
