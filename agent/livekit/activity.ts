/**
 * The `agent.activity` text stream: what the agent is doing right now, for the record button's activity ring
 * (src/components/ActivityRing.tsx). One small JSON message (AgentActivityEvent) per change of the set of activities or
 * of its line, never on a timer:
 *
 *   Thinking  the held turn being transcribed after the mic is released ("Working out what you said", push-to-talk),
 *             waiting for Jev (processTurn: "Understanding what you want"), the LLM until its first token (QwenLLM:
 *             "Thinking…"), the session's "thinking" state
 *   Reading   a read-only DB tool running (get_records / get_summary), loading the last saved entry for a correction
 *   Saving    writeRecord, update, undo, move (spoken turns and the confirm / undo / reassign RPCs)
 *   Fixing    the correction route (and the undo / reassign RPCs)
 *   Replying  the session's "speaking" state (with the browser voice the page adds its own speech)
 *
 * The line (`label`) names the work: "Working out what you said", "Understanding what you want", "Reading Expenses…",
 * "Saving to Expenses", "Replying" (src/lib/audio/activity.ts activityLabel, from the details given here: ACTIVITY_LINE
 * for Thinking, the table for Reading and Saving).
 *
 * Several can be on at once (the LLM thinking while a tool reads: Thinking + Reading). The ActivityTracker
 * (src/lib/audio/activity.ts) holds each one at least 250 ms so the ring does not flicker. Publishing is
 * fire-and-forget, like ingest events: nothing ever waits on it.
 */
import type { Room } from "@livekit/rtc-node";
import { ActivityTracker, type Activity } from "@/lib/audio/activity";
import { AGENT_ACTIVITY_TOPIC, type AgentActivityEvent } from "../contracts";

/** The Thinking lines, by what the agent is waiting on. */
export const ACTIVITY_LINE = {
  /** Push-to-talk: the mic was released, the turn's transcript is being finalised and committed. */
  hearing: "Working out what you said",
  /** The router's Jev call: intent, table and labels in one request (processTurn). */
  understanding: "Understanding what you want",
  /** The LLM writing its answer, until its first token. */
  thinking: "Thinking…",
} as const;

export function activityEvent(active: Activity[], label: string, at = new Date()): AgentActivityEvent {
  return { active, label, at: at.toISOString() };
}

/** A tracker whose every change is sent to the room on `agent.activity`. */
export function createActivityPublisher(room: Room): ActivityTracker {
  return new ActivityTracker((active, label) => {
    const lp = room.localParticipant;
    if (!lp) return;
    lp.sendText(JSON.stringify(activityEvent(active, label)), { topic: AGENT_ACTIVITY_TOPIC }).catch((e: Error) =>
      console.warn(`[agent] activity "${label}" not sent: ${e.message}`),
    );
  });
}

/** Runs `fn` as `activity` on the tracker when there is one (tests and scripts have none). */
export function during<T>(tracker: ActivityTracker | null | undefined, activity: Activity, fn: () => Promise<T>, detail?: string): Promise<T> {
  return tracker ? tracker.during(activity, fn, detail) : fn();
}
