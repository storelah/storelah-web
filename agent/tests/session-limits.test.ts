/**
 * The voice session's cost guards (agent/session/limits.ts): it ends after the maximum duration, or after the idle
 * time without the person speaking or tapping; activity restarts only the idle clock; it ends once.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SessionLimits, type SessionEndReason, type Timers } from "../session/limits";

/** A fake clock: timers fire when `advance` passes their time. */
function fakeTimers() {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = {
    set: (fn, ms) => {
      const id = next++;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clear: (id) => void pending.delete(id as number),
  };
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      const due = [...pending.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      pending.delete(due[0]);
      now = due[1].at;
      due[1].fn();
    }
    now = until;
  };
  return { timers, advance, pending };
}

const MIN = 60_000;

test("a quiet session ends after the idle time", () => {
  const { timers, advance } = fakeTimers();
  const ended: SessionEndReason[] = [];
  const limits = new SessionLimits({ maxMs: 10 * MIN, idleMs: 2 * MIN, onEnd: (r) => ended.push(r), timers });
  limits.start();
  advance(2 * MIN - 1);
  assert.deepEqual(ended, []);
  advance(1);
  assert.deepEqual(ended, ["idle"]);
  assert.equal(limits.ended, true);
});

test("speaking keeps it open, but not past the maximum duration", () => {
  const { timers, advance, pending } = fakeTimers();
  const ended: SessionEndReason[] = [];
  const limits = new SessionLimits({ maxMs: 10 * MIN, idleMs: 2 * MIN, onEnd: (r) => ended.push(r), timers });
  limits.start();
  for (let t = 0; t < 9; t++) {
    advance(MIN);
    limits.activity();
  }
  assert.deepEqual(ended, []);
  advance(MIN);
  assert.deepEqual(ended, ["max_duration"]);
  // Ending once: nothing left to fire, and activity after the end starts nothing.
  limits.activity();
  assert.equal(pending.size, 0);
  advance(10 * MIN);
  assert.deepEqual(ended, ["max_duration"]);
});

test("stop() cancels both clocks; 0 switches a limit off", () => {
  const a = fakeTimers();
  const ended: SessionEndReason[] = [];
  const limits = new SessionLimits({ maxMs: 10 * MIN, idleMs: 2 * MIN, onEnd: (r) => ended.push(r), timers: a.timers });
  limits.start();
  limits.stop();
  a.advance(60 * MIN);
  assert.deepEqual(ended, []);

  const b = fakeTimers();
  const off = new SessionLimits({ maxMs: 0, idleMs: 0, onEnd: () => assert.fail("a limit of 0 never ends the session"), timers: b.timers });
  off.start();
  assert.equal(b.pending.size, 0);
});
