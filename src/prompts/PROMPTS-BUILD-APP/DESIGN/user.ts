/**
 * BUILD APP · step 1 · DESIGN · user message
 * The person's own words, quoted, and today's date (a trip burndown's from / to, a goal's year need it).
 * The JSON Schema of the expected blueprint is appended by the shared JSON wrapper (PROMPTS-SHARED/JSON-REPAIR)
 * and the reply is validated and linted before use.
 */
import { localToday } from "@/lib/format";

export const designUserPrompt = (request: string, today = localToday()) => `Today is ${today}.\nDesign an app for this request:\n"""${request}"""`;
