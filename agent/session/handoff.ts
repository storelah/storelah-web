/**
 * Replying to a web capture handed off to the agent (docs/architecture/capture-pipeline.md, "Intent & handoff").
 *
 * The web capture pipeline asks Jev the same intent question as the router (src/lib/ingest/intent.ts). When the capture
 * is a question, a correction or chit-chat (or an entry plus a question) and Jev is sure, the dock opens a compact voice
 * channel and calls `ingest.submit_text` with `{ text, capture_id, intent, already_saved }`. Then:
 *
 *   verify the capture is this tenant's and this user's (DB lookup) ─▶ speak a fixed acknowledgement (≤ 6 words, cached)
 *     query / ingest_and_query / other ─▶ the LLM answers (read-only tools), told what was already said and saved;
 *                                         no Jev call: the web's intent is the route
 *     correction ─▶ the session's `last` is seeded from the user's most recent capture that saved a record, then the
 *                   ordinary correction route runs (undo / change value / move) with the intent forced. Jev is still
 *                   asked for the kind of correction and the target table (the acknowledgement covers its latency);
 *                   without Jev, undo words and parsed values decide.
 *
 * Everything here is pure or behind the `HandoffStore` / `ReplyDeps` seams, so it is tested without LiveKit, a
 * database or a model (agent/tests/handoff.test.ts). The Postgres store is agent/db/handoff.ts; IngestAgent wires it.
 */
import { z } from "zod";
import { INTENTS, type Intent, type JevAnswer, type RouterCall, type SchemaSnapshot } from "../contracts";
import { UUID_RE } from "../db/uuid";
import { ACK_CORRECTION, ACK_OTHER, ACK_QUERY, ACK_SAVED_QUESTION } from "../router/templates";
import type { LastRecord } from "./state";

export const MAX_TEXT_CHARS = 1000;

/** `ingest.submit_text` payload (RpcSubmitText). `intent` and `already_saved` only mean something with `capture_id`. */
export const SubmitTextPayload = z.object({
  text: z.string().trim().min(1).max(MAX_TEXT_CHARS),
  capture_id: z.string().regex(UUID_RE).optional(),
  intent: z.enum(INTENTS).optional(),
  already_saved: z.boolean().optional(),
});
export type SubmitTextArgs = z.infer<typeof SubmitTextPayload>;

export type CaptureReply = { captureId: string; intent: Intent | null; alreadySaved: boolean };

/** The hand-off part of a submit_text payload, or null for a plain typed entry. */
export function captureReplyOf(args: SubmitTextArgs): CaptureReply | null {
  if (!args.capture_id) return null;
  return { captureId: args.capture_id, intent: args.intent ?? null, alreadySaved: args.already_saved === true };
}

// ---------- The database seam ----------

export type CaptureOwner = { userId: string | null; status: string };
export type SavedRecord = { captureId: string; recordId: string; collectionId: string; data: Record<string, unknown> };

export interface HandoffStore {
  /** The capture as this tenant sees it (RLS), or null when it does not exist for this tenant. */
  capture(tenantId: string, captureId: string): Promise<CaptureOwner | null>;
  /** The record of the user's most recent capture that saved one (newest first), still live; null when there is none. */
  lastSaved(tenantId: string, userId: string): Promise<SavedRecord | null>;
}

/** The capture must exist for the session's tenant AND have been sent by the session's user. */
export async function verifyCapture(store: HandoffStore, tenantId: string, userId: string, captureId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const cap = await store.capture(tenantId, captureId);
  if (!cap) return { ok: false, error: "No such capture." };
  if (cap.userId !== userId) return { ok: false, error: "Not your capture." };
  return { ok: true };
}

// ---------- What is said ----------

/** The acknowledgement spoken first: what the agent is about to do, ≤ 6 words, from the fixed templates. */
export function ackFor(intent: Intent | null, alreadySaved: boolean): string {
  if (intent === "correction") return ACK_CORRECTION;
  if (intent === "other") return ACK_OTHER;
  if (alreadySaved && (intent === "ingest_and_query" || intent === "ingest")) return ACK_SAVED_QUESTION;
  return ACK_QUERY;
}

/** The system note for the LLM's reply: the situation, what was already said, and what not to claim. */
export function replyNote(intent: Intent, alreadySaved: boolean, ack: string): string {
  const base = `(System note: the user sent this from the app's capture box and it was handed to you to answer by voice. You already said "${ack}"; do not repeat it.`;
  if (intent === "other") return `${base} It is not about their data: reply in one short, friendly sentence.)`;
  if (intent === "query") return `${base} It is a question: answer it briefly with the read-only tools. Nothing was saved and you must not offer to save anything.)`;
  if (alreadySaved) return `${base} The app already saved the entry part. Do not save it again and do not talk about saving beyond what you said; answer only the question, briefly, with the read-only tools.)`;
  return `${base} The app could not save the entry part; say so in a few words at most once, then answer the question briefly with the read-only tools.)`;
}

// ---------- Corrections ----------

/** Undo words, in English and Malay: enough to undo without Jev when its call fails. */
const UNDO_RE = /\b(undo|delete|remove|cancel|never ?mind|scratch that|padam|buang|batal|hapus|tak jadi)\b/i;

const certain = (choice: string): JevAnswer => ({ choice, probabilities: { [choice]: 1 }, confidence: 1 });

/**
 * The router call with the web's intent in place of Jev's (the web asked the same question first). A failed Jev call
 * still routes: for a correction, undo words give `correction_kind: undo`, and parsed values a value change.
 */
export function forcedCall(call: RouterCall, intent: Intent, text: string): RouterCall {
  const answers: Record<string, JevAnswer> = { ...(call.answers ?? {}), intent: certain(intent) };
  if (intent === "correction" && !answers.correction_kind && UNDO_RE.test(text)) answers.correction_kind = certain("undo");
  return { ...call, answers };
}

/** The session's `last` for a correction, from the user's most recent saved web capture (null when its table is gone). */
export function seedLast(schema: SchemaSnapshot, saved: SavedRecord | null): LastRecord | null {
  if (!saved) return null;
  const table = schema.tables.find((t) => t.collectionId === saved.collectionId);
  if (!table) return null;
  return { recordId: saved.recordId, tableKey: table.key, data: saved.data, turnId: `capture:${saved.captureId}` };
}

// ---------- The reply ----------

export type ReplyDeps = {
  store: HandoffStore;
  tenantId: string;
  userId: string;
  schema: () => SchemaSnapshot;
  /** Starts the turn's latency clock (voice.capture_reply), once the capture is verified. */
  started: (reply: CaptureReply) => void;
  speak: (text: string) => void;
  /** Runs `text` as a correction turn with `last` seeded (when found) and speaks its outcome. */
  correct: (text: string, last: LastRecord | null) => Promise<void>;
  /** The LLM's reply to `text`, with `note` as extra instructions. */
  answer: (text: string, note: string) => void;
  /** A capture handed off without an intent: the ordinary turn (the agent's own Jev call decides). */
  plain: (text: string) => Promise<void>;
};

export type ReplyResult = { ok: true; route: "llm" | "correct" | "plain"; ack: string } | { ok: false; error: string };

export async function replyToCapture(deps: ReplyDeps, reply: CaptureReply, text: string): Promise<ReplyResult> {
  const verified = await verifyCapture(deps.store, deps.tenantId, deps.userId, reply.captureId);
  if (!verified.ok) return verified;
  deps.started(reply);
  const ack = ackFor(reply.intent, reply.alreadySaved);
  deps.speak(ack);
  if (!reply.intent) {
    await deps.plain(text);
    return { ok: true, route: "plain", ack };
  }
  if (reply.intent === "correction") {
    const saved = await deps.store.lastSaved(deps.tenantId, deps.userId).catch((e: Error) => {
      console.warn(`[agent] last saved entry not loaded: ${e.message}`);
      return null;
    });
    await deps.correct(text, seedLast(deps.schema(), saved));
    return { ok: true, route: "correct", ack };
  }
  deps.answer(text, replyNote(reply.intent, reply.alreadySaved, ack));
  return { ok: true, route: "llm", ack };
}

// ---------- Once per capture ----------

/**
 * One reply per handed-off capture in a session. The page retries `ingest.submit_text` when a call fails in transit
 * (src/lib/audio/rpc-retry.ts), so the same capture can arrive twice: the second call gets the first one's result
 * (waiting for it when it is still running) and nothing is said twice. A run that throws is forgotten, so a retry
 * after an unexpected error runs again. The oldest entries go past `max`.
 */
export class OncePerCapture<V> {
  readonly #runs = new Map<string, Promise<V>>();

  constructor(private readonly max = 100) {}

  /** `fn`'s result for `captureId`, run only the first time; `duplicate` when an earlier call's result is reused. */
  run(captureId: string, fn: () => Promise<V>): { result: Promise<V>; duplicate: boolean } {
    const known = this.#runs.get(captureId);
    if (known) return { result: known, duplicate: true };
    // A synchronous throw becomes a rejection like any other.
    const result = (async () => fn())();
    this.#runs.set(captureId, result);
    result.catch(() => {
      if (this.#runs.get(captureId) === result) this.#runs.delete(captureId);
    });
    while (this.#runs.size > this.max) this.#runs.delete(this.#runs.keys().next().value as string);
    return { result, duplicate: false };
  }

  has(captureId: string): boolean {
    return this.#runs.has(captureId);
  }
}
