/**
 * INGEST DATA · step 2 · DECIDE · Qwen fallback (only when no Jev route is configured)
 * The same questions as questions.ts, rendered as JSON for QWEN_MODEL_EXTRACT, which answers with an
 * option key and a self-reported confidence per question. Less calibrated than Jev, no distribution.
 */
import type { ChoiceQuestion } from "@/lib/ai/jev";

export const FALLBACK_SYSTEM_PROMPT =
  "You classify short personal data entries. Answer every question by choosing exactly one option key from its criteria. Report a calibrated confidence between 0 and 1 for each answer.";

export const fallbackUserPrompt = (transcript: string, questions: Record<string, ChoiceQuestion>) =>
  `Entry: """${transcript}"""\n\nQuestions (question key -> {instructions, criteria: option key -> description}):\n${JSON.stringify(questions, null, 1)}\n\nReturn {"answers": {"<question key>": {"choice": <option key>, "confidence": n}}}. Include every question.`;
