/**
 * The record button's hand-off to the voice agent, as pure rules (no React, no network), so they can be tested alone.
 *
 * When the capture pipeline's intent model (Jev) says an entry is not purely "add data" (a question, a correction,
 * a chat, or an entry plus a question), GET /api/captures/:id carries `intent` with `handoff: true`. The record button
 * then opens the voice channel AT ONCE, with nothing to pick: handoffPlan() says whether the capture can be sent now or
 * must wait for its final status (an entry plus a question is being saved: the agent is told whether it was), and the
 * activity ring (src/lib/audio/activity.ts) shows what the agent is doing meanwhile.
 *
 *   intent.handoff ─▶ handoffPlan(intent, status) ─▶ voice channel (send now, or once the save is known)
 */

import { INTENTS, type CaptureIntent, type Intent } from "@/lib/ingest/intent";

/** `intent` on GET /api/captures/:id (null until Jev has answered): src/lib/ingest/intent.ts. */
export type { CaptureIntent };
export type CaptureIntentChoice = Intent;
/** What the rules read of an intent; probabilities may be partial (a missing option counts as 0). */
export type IntentLike = { choice: Intent; probabilities: Partial<Record<Intent, number>> };

/** What each intent is called in the ring's caption and in Logs. */
export const INTENT_LABEL: Record<CaptureIntentChoice, string> = {
  ingest: "Entry",
  query: "Question",
  ingest_and_query: "Entry + question",
  correction: "Correction",
  other: "Chat",
};

/** Whether a polled capture goes to the voice agent: Jev answered and asked for a hand-off. */
export const wantsHandoff = <T extends { handoff: boolean }>(intent: T | null | undefined): intent is T => !!intent && intent.handoff === true;

/**
 * What the record button does with a handed-off capture, given its status when the intent arrives:
 *  - `voice`: open the voice channel (always, for a hand-off; nothing is asked).
 *  - `waitForFinal`: the pipeline is still saving the entry part (an entry plus a question): the channel connects now,
 *    and the capture is sent once its final status says whether it was saved (held for confirmation is not).
 *  - `alreadySaved`: the agent is told the entry part was saved, so it does not save it again.
 */
export type HandoffPlan = { voice: boolean; waitForFinal: boolean; alreadySaved: boolean };

export function handoffPlan(intent: { choice: Intent; handoff: boolean } | null | undefined, status: string): HandoffPlan {
  if (!wantsHandoff(intent)) return { voice: false, waitForFinal: false, alreadySaved: false };
  const pipelineSaves = intent.choice === "ingest_and_query" || intent.choice === "ingest";
  const saved = status === "saved" || status === "confirmed";
  return { voice: true, waitForFinal: status === "processing" && pipelineSaves, alreadySaved: saved };
}

/** Shares that sum to 1, in the fixed intent order; zero or junk values dropped. */
export function shares(probabilities: IntentLike["probabilities"]): { key: CaptureIntentChoice; share: number }[] {
  const kept = INTENTS.map((key) => ({ key, p: Number(probabilities[key] ?? 0) })).filter((x) => Number.isFinite(x.p) && x.p > 0);
  const total = kept.reduce((s, x) => s + x.p, 0);
  return total > 0 ? kept.map((x) => ({ key: x.key, share: x.p / total })) : [];
}

/** "Question 82% · Entry 14%": the two likeliest intents, largest first (ties keep the intent order). */
export function topTwoCaption(probabilities: IntentLike["probabilities"]): string {
  return shares(probabilities)
    .slice()
    .sort((x, y) => y.share - x.share)
    .slice(0, 2)
    .map((x) => `${INTENT_LABEL[x.key]} ${Math.round(x.share * 100)}%`)
    .join(" · ");
}

// ---------- The voice channel ----------

/** The voice channel ends itself after this long with nobody speaking, to save credits. */
export const VOICE_IDLE_MS = 45_000;
export const idleExpired = (lastActivity: number, now: number, limit = VOICE_IDLE_MS) => now - lastActivity >= limit;
