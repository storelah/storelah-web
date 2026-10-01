/**
 * Jev by TypeSafe AI: a decision model, not a text generator. It takes a
 * `state` (here: the transcript) and typed questions, and returns for each
 * Choice question the chosen option, the full probability distribution and a
 * confidence. That is exactly the "binning" step: which table does this entry
 * belong to, and which label values apply.
 */
import { env } from "@/lib/env";

export type ChoiceQuestion = {
  type: "choice";
  instructions: string;
  /** option name -> description (string or structured {what, not_for, examples}) */
  criteria: Record<string, string | Record<string, unknown>>;
};

export type ChoiceAnswer = {
  type: "choice";
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
};

export type JevResponse = {
  model: string;
  answers: Record<string, ChoiceAnswer>;
  usage?: { input_tokens: number; output_tokens: number };
};

export function jevAvailable(): boolean {
  return env.jev() !== null;
}

export async function askJev(state: string, questions: Record<string, ChoiceQuestion>): Promise<JevResponse & { ms: number }> {
  const cfg = env.jev();
  if (!cfg) throw new Error("TYPESAFE_API_KEY is not set");
  const started = Date.now();
  const res = await fetch("https://api.typesafe.ai/v1/systemone", {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: cfg.model, state, questions }),
  });
  if (!res.ok) throw new Error(`Jev failed: ${res.status} ${await res.text()}`);
  const json = (await res.json()) as JevResponse;
  return { ...json, ms: Date.now() - started };
}
