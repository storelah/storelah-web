/**
 * INGEST DATA · step 2 · DECIDE · Qwen fallback (only when no Jev route is configured, or Jev failed)
 * The same questions and context as Jev gets (questions.ts: the entry, plus the person's similar past entries when
 * there are any), rendered as JSON for QWEN_MODEL_EXTRACT, which answers with an option key and a self-reported
 * confidence per question. Less calibrated than Jev, no distribution. No app- or domain-specific examples: the table
 * descriptions inside the questions carry what each table holds.
 */
import type { ChoiceQuestion } from "@/lib/ai/jev";

export const FALLBACK_SYSTEM_PROMPT =
  "You file short personal data entries into the person's own tables. Answer every question by choosing exactly one option key from its criteria, judging by what each option says an entry holds and by the person's past entries when they are given. Report a calibrated confidence between 0 and 1 for each answer: how likely your choice is right.";

export const fallbackUserPrompt = (transcript: string, questions: Record<string, ChoiceQuestion>, past?: string | null) =>
  `${past ? `${past}\n\n` : ""}Entry: """${transcript}"""\n\nQuestions (question key -> {instructions, criteria: option key -> description}):\n${JSON.stringify(questions, null, 1)}\n\nReturn {"answers": {"<question key>": {"choice": <option key>, "confidence": n}}}. Include every question.`;
