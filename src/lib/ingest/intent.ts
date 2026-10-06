/**
 * What a person is doing with an utterance: adding data, asking about it, both, correcting the last entry, or chatting.
 * One Choice question, asked in the SAME Jev request as routing by both ingest paths, so the web capture and the voice
 * agent judge intent with the same wording and the same options:
 *   - the web capture pipeline (src/prompts/PROMPTS-INGEST-DATA/DECIDE/questions.ts): anything but a plain "add data"
 *     that Jev is sure enough about is handed off to the voice agent, which replies by voice (`captureIntent`);
 *   - the voice agent's router (agent/router/questions.ts), which routes every turn on it (agent/router/decide.ts).
 *
 * Model-free and import-free at runtime (the ChoiceQuestion import is a type), so the agent tests load it directly.
 */
import type { ChoiceQuestion } from "@/lib/ai/jev";

export const INTENTS = ["ingest", "query", "ingest_and_query", "correction", "other"] as const;
export type Intent = (typeof INTENTS)[number];

export const isIntent = (v: unknown): v is Intent => typeof v === "string" && (INTENTS as readonly string[]).includes(v);

export const INTENT_CRITERIA: Record<Intent, ChoiceQuestion["criteria"][string]> = {
  ingest: {
    what: "Adds a new entry to keep: money spent or received, a workout, a task or to-do, a note, an item to buy, a book read. Also a short reply that only gives a detail the agent just asked for (\"40\", \"the first one\", \"expenses\").",
    examples: ["lunch twelve ringgit", "grab ke office RM15", "lari 5km pagi tadi", "remind me to call mum", "add eggs to the grocery list"],
  },
  query: {
    what: "Asks about entries already saved (totals, lists, when, how much, how many) or asks the assistant a question, without adding anything.",
    examples: ["how much did I spend on food this week", "berapa belanja semalam", "what's on my to-do list"],
  },
  ingest_and_query: {
    what: "Adds a new entry AND asks a question in the same breath.",
    examples: ["lunch 12 ringgit, how much have I spent today?", "log a 5k run, how many runs this month?"],
  },
  correction: {
    what: "Fixes or undoes an entry already saved, usually the last one (\"that\", \"it\", \"the last one\"): a different value, removing it, or putting it in another table. Not a new entry.",
    examples: ["no, it was 50", "undo that", "padam", "salah, 15 ringgit", "that should be groceries", "move it to income"],
  },
  other: {
    what: "Anything else: greetings, thanks, small talk, talking to someone else, an unfinished or unintelligible fragment.",
    examples: ["hello", "thanks", "okay", "can you hear me"],
  },
};

/** The intent question; `loose` is the caller's note on how loosely people dictate (each path has its own). */
export function intentQuestion(loose: string): ChoiceQuestion {
  return {
    type: "choice",
    instructions: `What is the person doing with the new utterance? ${loose}`,
    criteria: Object.fromEntries(INTENTS.map((i) => [i, INTENT_CRITERIA[i]])),
  };
}

// ---------- The web capture's hand-off rule ----------

/**
 * `capture.decision.intent`, written to the row as soon as Jev answers (the dock polls it). `handoff`: the voice agent
 * should reply to this capture. `forced`: the person asked to save it as an entry anyway (POST /api/captures/:id
 * { action: "ingest" }), so the intent was ignored and handoff is false.
 */
export type CaptureIntent = { choice: Intent; probabilities: Record<Intent, number>; confidence: number; handoff: boolean; forced?: true };

type AnswerLike = { choice: string; probabilities: Record<string, number>; confidence: number };

/**
 * The capture's intent from Jev's `intent` answer, or null when it was not answered (or answered off the list).
 * handoff = the choice is not "ingest" AND P(choice) ≥ `threshold` (CAPTURE_T_HANDOFF): when unsure, the capture is
 * ingested as before, so the fast path never regresses. P(choice) is the distribution's value, or the confidence when the
 * distribution lacks it (the Qwen fallback reports only its choice).
 */
export function captureIntent(answer: AnswerLike | undefined, threshold: number): CaptureIntent | null {
  if (!answer || !isIntent(answer.choice)) return null;
  const probabilities = Object.fromEntries(INTENTS.map((i) => [i, answer.probabilities[i] ?? 0])) as Record<Intent, number>;
  const p = answer.probabilities[answer.choice] ?? answer.confidence;
  return { choice: answer.choice, probabilities, confidence: answer.confidence, handoff: answer.choice !== "ingest" && p >= threshold };
}

/**
 * What the capture pipeline does with a handed-off capture: "handoff" (nothing is written, no extraction; the voice
 * agent answers, or performs the correction) for query / correction / other; "ingest" for everything else, including
 * ingest_and_query, which is saved as usual AND handed off for the question part.
 */
export function handoffAction(intent: CaptureIntent | null): "handoff" | "ingest" {
  return intent?.handoff && intent.choice !== "ingest_and_query" && intent.choice !== "ingest" ? "handoff" : "ingest";
}
