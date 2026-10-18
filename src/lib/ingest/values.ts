/**
 * Corrections to the rows a capture is about to save, from what the system can see for itself: the transcript, the
 * table's fields and the person's own earlier values. No model, no database (the pipeline reads the history and the
 * recent captures and passes them in), so every rule here is tested on its own (agent/tests/capture-values.test.ts).
 *
 *   splitEach        "X and Y, N each" / "both N" is one row per item with N each, never one row of the total
 *   collapseRepeats  the same sentence said again ("paid 300 today. paid 300 today.") is one row, not two
 *   recoverDecimals  "1569" heard for a price in a field whose amounts are 3 to 30 is 15.69 (speech-to-text drops the point)
 *   nearDuplicate    a transcript near-identical to one saved a moment ago is the same entry sent twice
 */
import type { Field } from "@/lib/db/schema";
import type { Candidate, ParsedValues } from "./types";
import { isNoteLike } from "./plan";
import { cleanTextSpan, cleanTextValue } from "./record";

type Row = Record<string, unknown>;
const numeric = (f: Pick<Field, "type">) => f.type === "currency" || f.type === "number";

function envNum(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** How far back a near-identical transcript counts as the same entry sent again (CAPTURE_DEDUP_WINDOW_MS; 0 = off). */
export const dedupWindowMs = () => envNum("CAPTURE_DEDUP_WINDOW_MS", 120_000);
/** Whether a spoken whole number far above a field's usual amounts is read as a price whose point was lost (CAPTURE_DECIMAL_RECOVERY; 0 = off). */
export const decimalRecoveryOn = () => envNum("CAPTURE_DECIMAL_RECOVERY", 1) !== 0;

// ---------- "each" / "both" ----------

/** A value said for every item: "N each", "each N", "both N", "N apiece", "N for each", Malay "setiap satu", "masing-masing". */
const EACH = /\b(each|both|apiece|per item|for each|every one|setiap satu|masing-masing|masing masing|satu-satu)\b/i;
const LIST_SPLIT = /\s*(?:,|&|\band\b|\bdan\b|\bplus\b|\bwith\b|\bserta\b)\s*/i;

/**
 * "Fried rice and noodles, ten each" (or "both ten", "each ten") names k ≥ 2 items with one value N for every one. The
 * LLM tends to return one row of k × N (or of N); this returns one row per item, each with N in the numeric field that
 * held N or k × N and the item's own words in the first short text field. Rows that already match the items are
 * kept, with a k × N value corrected to N. Anything else (no list, no value next to the cue) is returned as it came.
 */
export function splitEach(transcript: string, parsed: ParsedValues, fields: Field[], rows: Row[]): Row[] {
  const cue = EACH.exec(transcript);
  if (!cue || rows.length === 0) return rows;
  const at = cue.index;
  const end = at + cue[0].length;
  // The value next to the cue: just before it ("10 each") or just after it ("each 10", "both 10").
  const near = (c: Candidate) => (c.span[1] <= at && transcript.slice(c.span[1], at).trim().split(/\s+/).filter(Boolean).length <= 1) || (c.span[0] >= end && transcript.slice(end, c.span[0]).trim().split(/\s+/).filter(Boolean).length <= 1);
  const value = parsed.candidates.find((c) => (c.role === "amount" || c.role === "number") && typeof c.value === "number" && near(c));
  if (!value) return rows;
  const n = value.value as number;
  // The items: the words around the values and the cue, split on list words ("and", ",", "dan").
  const words = cleanTextSpan(`${transcript.slice(0, at)} ${transcript.slice(end)}`, shift(parsed, at, end));
  const names = words.split(LIST_SPLIT).map((x) => x.trim()).filter((x) => x && /[a-zà-ɏ]/i.test(x));
  const k = names.length;
  if (k < 2) return rows;
  const num = fields.find((f) => numeric(f) && rows.some((r) => r[f.key] === n || r[f.key] === n * k));
  if (!num) return rows;
  const text = fields.find((f) => f.type === "text" && !isNoteLike(f));
  if (rows.length >= k) return rows.map((r) => (r[num.key] === n * k ? { ...r, [num.key]: n } : r));
  const base = rows.find((r) => r[num.key] === n * k || r[num.key] === n) ?? rows[0];
  return names.map((name) => ({ ...base, [num.key]: n, ...(text ? { [text.key]: name } : {}) }));
}

/** The candidates with spans moved for a transcript whose [at, end) was replaced by one space. */
function shift(parsed: ParsedValues, at: number, end: number): ParsedValues {
  const cut = end - at - 1;
  const candidates = parsed.candidates
    .filter((c) => c.span[1] <= at || c.span[0] >= end)
    .map((c) => (c.span[0] >= end ? { ...c, span: [c.span[0] - cut, c.span[1] - cut] as [number, number] } : c));
  return { ...parsed, candidates };
}

// ---------- text values ----------

/** Every text value of the rows as a person would type it (record.ts cleanTextValue); a note-like field keeps its prose. */
export function cleanTextFields(fields: Field[], rows: Row[]): Row[] {
  const texts = fields.filter((f) => f.type === "text");
  if (texts.length === 0) return rows;
  return rows.map((r) => {
    const out = { ...r };
    for (const f of texts) if (typeof out[f.key] === "string") out[f.key] = cleanTextValue(out[f.key] as string, isNoteLike(f));
    return out;
  });
}

/** The LLM's rows made right where the transcript can tell: text values cleaned, "each" lists split, repeated takes folded. */
export function polishRows(transcript: string, parsed: ParsedValues, fields: Field[], rows: Row[]): Row[] {
  return collapseRepeats(transcript, splitEach(transcript, parsed, fields, cleanTextFields(fields, rows)));
}

// ---------- repeats ----------

/** Lowercase words with punctuation and hesitations gone: what two takes of the same sentence share. */
export function normalizeTranscript(text: string): string {
  return text
    .toLowerCase()
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/[^\p{L}\p{N}.\s]+/gu, " ")
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ")
    .replace(/\b(?:uh+|um+|umm+|erm+|er|hmm+|mm+|ah+|eh+)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The shortest run of words the normalised text is that run repeated ("paid 300 today paid 300 today" → "paid 300 today"). */
function period(words: string[]): string[] {
  for (let p = 1; p <= words.length / 2; p++) {
    if (words.length % p !== 0) continue;
    if (words.every((w, i) => w === words[i % p])) return words.slice(0, p);
  }
  return words;
}

/** The transcript with an exact repetition of itself folded to one take; otherwise the normalised words. */
function foldedWords(text: string): string[] {
  return period(normalizeTranscript(text).split(" ").filter(Boolean));
}

/**
 * The same sentence said several times ("Paid 300 today. Paid 300 today.") describes one row: identical rows are
 * folded to one when the transcript is a repetition of one take. Two identical rows from a transcript that names two
 * things ("a coffee and a coffee") are left alone.
 */
export function collapseRepeats(transcript: string, rows: Row[]): Row[] {
  if (rows.length < 2) return rows;
  const words = normalizeTranscript(transcript).split(" ").filter(Boolean);
  if (period(words).length === words.length) return rows;
  const seen = new Set<string>();
  return rows.filter((r) => {
    const key = JSON.stringify(Object.keys(r).sort().map((k) => [k, r[k]]));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---------- near-duplicate captures ----------

function editDistance(a: string[], b: string[]): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/**
 * Whether two transcripts are the same entry: the same numbers in the same order, and the same words once punctuation,
 * hesitations and a repeated take are gone, allowing one word in eight to differ (a mishearing on the second take).
 * Never for two different amounts ("coffee 5" and "coffee 6"), never for an empty transcript.
 */
export function nearDuplicate(a: string, b: string): boolean {
  const wa = foldedWords(a);
  const wb = foldedWords(b);
  if (wa.length === 0 || wb.length === 0) return false;
  const nums = (w: string[]) => w.filter((x) => /\d/.test(x)).join(" ");
  if (nums(wa) !== nums(wb)) return false;
  if (wa.join(" ") === wb.join(" ")) return true;
  const longer = Math.max(wa.length, wb.length);
  if (longer < 3) return false;
  return editDistance(wa, wb) <= Math.floor(longer / 8);
}

// ---------- decimals lost by speech-to-text ----------

export type DecimalFix = { field: string; from: number; to: number };

function quantile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

/** Numeric fields of the rows holding a whole number recoverDecimals could read as a price: worth reading the history for. */
export function decimalSuspects(fields: Field[], rows: Row[], transcript: string): string[] {
  return fields
    .filter((f) => numeric(f) && rows.some((r) => suspect(r[f.key], transcript)))
    .map((f) => f.key);
}

/** A whole number of 3 to 5 digits, not a round hundred, said as those very digits (no separator, no point, no "k"). */
function suspect(v: unknown, transcript: string): v is number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 100 || v >= 100_000 || v % 100 === 0) return false;
  return new RegExp(`(?<![\\d.,])${v}(?![\\d.,]|\\s*k\\b)`, "i").test(transcript);
}

/**
 * Speech-to-text writes "fifteen sixty nine" as 1569 as often as 15.69. A spoken whole number is read as hundredths
 * when the person's own history for that field says so: at least `minHistory` earlier values, the number above ten
 * times their 90th percentile, and the number / 100 inside their usual range (a third of the 10th percentile to
 * three times the 90th). A genuinely large amount in a field that usually holds large amounts is never touched, nor
 * one whose cents reading would itself be unusual. Returns the rows (corrected) and what was changed.
 */
export function recoverDecimals(fields: Field[], rows: Row[], transcript: string, history: Record<string, number[]>, minHistory = 5): { rows: Row[]; fixes: DecimalFix[] } {
  const fixes: DecimalFix[] = [];
  const out = rows.map((r) => {
    let row = r;
    for (const f of fields) {
      const v = r[f.key];
      if (!numeric(f) || !suspect(v, transcript)) continue;
      const h = (history[f.key] ?? []).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
      if (h.length < minHistory) continue;
      const p10 = quantile(h, 0.1);
      const p90 = quantile(h, 0.9);
      const cents = Math.round(v) / 100;
      if (v > 10 * p90 && cents >= p10 / 3 && cents <= p90 * 3) {
        row = { ...row, [f.key]: cents };
        fixes.push({ field: f.key, from: v, to: cents });
      }
    }
    return row;
  });
  return { rows: out, fixes };
}
