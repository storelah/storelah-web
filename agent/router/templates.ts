/**
 * What the agent says when it does not hand the turn to the LLM. Templates, not generation: they cost nothing, are
 * spoken the moment the route is known, and stay short because a confirmation is heard after every entry (a
 * confirmation is at most 8 words). Amounts are written the way they are said ("40 ringgit", "12 ringgit 50"), never
 * "RM40" or a currency symbol: Qwen TTS reads "RM12" as "R M twelve" (heard back that way, 2026-10-05). Templates stay
 * in English because the Malay voice is weak; anything echoed from the transcript goes through `speakable` first.
 */
import type { Field } from "@/lib/db/schema";
import type { Candidate, ProposedRecord, TableCtx } from "../contracts";

const CURRENCY_WORDS: Record<string, [one: string, many: string]> = {
  MYR: ["ringgit", "ringgit"],
  USD: ["dollar", "dollars"],
  SGD: ["Singapore dollar", "Singapore dollars"],
  AUD: ["dollar", "dollars"],
  EUR: ["euro", "euros"],
  GBP: ["pound", "pounds"],
};

function num(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/** 40 → "40 ringgit", 12.5 → "12 ringgit 50", 0.5 → "50 sen". Other currencies: "12.50 dollars". */
export function sayAmount(value: number, currency = "MYR"): string {
  const code = currency.toUpperCase();
  if (code === "MYR") {
    const whole = Math.floor(value);
    const sen = Math.round((value - whole) * 100);
    if (sen === 0) return `${whole} ringgit`;
    if (whole === 0) return `${sen} sen`;
    return `${whole} ringgit ${String(sen).padStart(2, "0")}`;
  }
  const words = CURRENCY_WORDS[code];
  const amount = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return words ? `${amount} ${value === 1 ? words[0] : words[1]}` : `${amount} ${code}`;
}

/** A field value as spoken: amounts with their currency, numbers with their unit. */
export function sayValue(field: Pick<Field, "type" | "options">, value: unknown): string {
  if (typeof value === "number") {
    if (field.type === "currency") return sayAmount(value, field.options.currency);
    return field.options.unit ? `${num(value)} ${field.options.unit}` : num(value);
  }
  if (field.type === "select") return speakable(field.options.choices?.find((c) => c.value === value)?.label ?? String(value));
  return speakable(String(value));
}

/** A table's name for speech, cut to three words so the sentence it sits in stays short. */
function name(table: Pick<TableCtx, "label">): string {
  return speakable(table.label).split(/\s+/).slice(0, 3).join(" ");
}

/** "Saved 40 ringgit to Expenses." / "Saved 5 km to Workouts." / "Saved to To-dos." */
export function confirmSaved(record: Pick<ProposedRecord, "table" | "data">): string {
  const { table, data } = record;
  const money = table.fields.find((f) => f.type === "currency" && typeof data[f.key] === "number");
  if (money) return `Saved ${sayValue(money, data[money.key])} to ${name(table)}.`;
  const measured = table.fields.find((f) => f.type === "number" && typeof data[f.key] === "number" && f.options.unit);
  if (measured) return `Saved ${sayValue(measured, data[measured.key])} to ${name(table)}.`;
  return `Saved to ${name(table)}.`;
}

/** Binning failed: name the one or two likeliest tables, or ask openly. */
export function askTable(candidates: (Pick<TableCtx, "label"> & { app?: Pick<TableCtx["app"], "name"> })[]): string {
  if (candidates.length >= 2) {
    const [a, b] = candidates;
    // Two apps can each have an "Expenses" table: "Expenses or Expenses?" answers nothing, so the app names them apart.
    if (name(a) === name(b) && a.app && b.app) return `${name(a)} in ${speakable(a.app.name)} or ${speakable(b.app.name)}?`;
    return `${name(a)} or ${name(b)}?`;
  }
  if (candidates.length === 1) return `Save that to ${name(candidates[0])}?`;
  return "Which table should I save that to?";
}

/** A required field is missing. */
export function askField(field: Pick<Field, "type" | "label">): string {
  if (field.type === "currency") return "How much was it?";
  if (field.type === "date" || field.type === "datetime") return "Which day was it?";
  return `What was the ${field.label.toLowerCase()}?`;
}

/** Several candidates for one value: "Was it 12 or 40 ringgit?" */
export function askWhichValue(role: Candidate["role"], candidates: Candidate[], currency?: string): string {
  const [a, b] = candidates;
  if (!a || !b) return role === "date" ? "Which day was it?" : "How much was it?";
  if (role === "amount") return `Was it ${sayAmount(a.value as number, currency)} or ${sayAmount(b.value as number, currency)}?`;
  if (role === "date" || role === "datetime") return `Was that ${speakable(a.text)} or ${speakable(b.text)}?`;
  return `Was it ${num(a.value as number)} or ${num(b.value as number)}?`;
}

/**
 * Text that will be spoken, made safe for TTS: "RM12" / "rm 12.50" / "MYR 5" become "12 ringgit" / "12 ringgit 50",
 * "$12" becomes "12 dollars", and any stray currency symbol or "RM" is dropped.
 */
export function speakable(text: string): string {
  return text
    .replace(/\b(?:rm|myr)\s*(\d+(?:\.\d+)?)/gi, (_, n: string) => sayAmount(Number(n)))
    .replace(/\$\s*(\d+(?:\.\d+)?)/g, (_, n: string) => sayAmount(Number(n), "USD"))
    .replace(/\b(?:rm|myr)\b|[$€£¥]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const UNDONE = "Undone.";
export const ASK_MOVE_TABLE = "Which table should it go to?";
export const ASK_NEW_VALUE = "What should I change it to?";

/** "Changed to 50." — the first changed value, spoken. */
export function confirmChanged(table: TableCtx | undefined, patch: Record<string, unknown>): string {
  const [key, value] = Object.entries(patch)[0] ?? [];
  if (key === undefined) return "Changed.";
  const field = table?.fields.find((f) => f.key === key);
  const said = field ? sayValue(field, value) : String(value);
  return `Changed to ${said.split(/\s+/).length > 5 ? said.split(/\s+/).slice(0, 5).join(" ") : said}.`;
}

export function confirmMoved(table: Pick<TableCtx, "label">): string {
  return `Moved to ${name(table)}.`;
}

/** Word count as a listener hears it: used by tests to hold confirmations to 8 words. */
export function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * The first thing said when a web capture is handed off to the agent (ingest.submit_text with capture_id), before
 * anything else runs, so a reply is heard as soon as the channel is up. At most 6 words, fixed (served from the phrase
 * cache after the first time; they are among its startup phrases).
 */
export const ACK_QUERY = "Let me check.";
export const ACK_CORRECTION = "Fixing that.";
export const ACK_SAVED_QUESTION = "Saved. Now, your question.";
export const ACK_OTHER = "Okay.";
export const HANDOFF_ACKS = [ACK_QUERY, ACK_CORRECTION, ACK_SAVED_QUESTION, ACK_OTHER] as const;
