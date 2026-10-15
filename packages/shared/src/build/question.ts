/**
 * The builder's question card (the ask_preference tool, ./tools.ts), the same on the web (src/components/BuildChat.tsx)
 * and in the Expo app (apps/mobile/src/features/build/parts/QuestionCard.tsx): the options plus "Something else" with
 * the person's own words, the answer they make (the tool's output, the options joined with ", "), and, once answered,
 * which options that answer holds and what was typed. Pure: server or client.
 */

/** The "Something else" row's value; never an option's own text. */
export const OTHER = "__other__";

/** The row that lets the person answer in their own words. */
export const OTHER_LABEL = "Something else";

/**
 * The answer the picks make: the options picked, in the order picked, then the typed words when "Something else" is
 * picked. Null while it is not ready to send: nothing picked, or "Something else" picked with nothing typed.
 */
export function questionAnswer(picked: readonly string[], typed: string): string | null {
  const other = picked.includes(OTHER);
  const words = typed.trim();
  if (other && !words) return null;
  const chosen = [...picked.filter((p) => p !== OTHER), ...(other ? [words] : [])];
  return chosen.length ? chosen.join(", ") : null;
}

/**
 * A given answer read back against the options: which of them it holds, and the words that match none (shown as
 * "Something else: …"). An answer that holds no option is all typed words, commas and all.
 */
export function givenAnswer(answer: string | null, options: readonly string[]): { chosen: string[]; typed: string } {
  if (answer == null) return { chosen: [], typed: "" };
  const parts = answer.split(", ");
  const chosen = options.filter((o) => parts.includes(o));
  if (!chosen.length) return { chosen, typed: answer };
  return { chosen, typed: parts.filter((p) => !options.includes(p)).join(", ") };
}
