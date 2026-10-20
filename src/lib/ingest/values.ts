/**
 * Corrections to the rows a capture is about to save, from what the system can see for itself: the transcript, the
 * table's fields and the person's own earlier values. No model, no database (the pipeline reads the history and the
 * recent captures and passes them in), so every rule here is tested on its own (agent/tests/capture-values.test.ts).
 *
 * The model's numbers are trusted as it returns them: no rule here rewrites, drops or splits a number the model read.
 * What protects them is upstream, by construction: EXTRACT is never shown a number an earlier entry did not say
 * (memory.ts extractContext), so it cannot copy one, and its rules say how lists, totals and readings are read
 * (EXTRACT/system.ts). An amount that may have lost its decimal point is never changed either: the entry is held.
 *
 *   collapseRepeats  the same sentence said again ("paid 300 today. paid 300 today.") is one row, not two
 *   recoverDecimals  "1569" heard for a price in a field whose amounts are 3 to 30 may be 15.69 (speech-to-text drops the
 *                    point); the pipeline holds such an entry to ask which reading, never saving either on a guess
 *   sameEntry        the identical entry accepted again seconds apart (a double tap) is the same entry sent twice
 *   oneTake          an utterance that is one take said again ("<item> ten, <item> ten") is read as that one take
 *   keepPlaced       the one value the record builder placed is kept when the model's one row dropped every number
 *   nameFields       a field that names a thing or a person holds the noun phrase, not the action (names.ts)
 */
import type { Field } from "@/lib/db/schema";
import { isNoteLike } from "./plan";
import { cleanTextValue } from "./record";
import { nameFields, type SaidRows } from "./names";
import { minorFactor } from "./parse";

type Row = Record<string, unknown>;
const numeric = (f: Pick<Field, "type">) => f.type === "currency" || f.type === "number";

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

/**
 * The person's earlier entries of the table, as the pipeline read them for the EXTRACT context (memory.ts): the similar
 * entries and the newest rows, for their wording in the name fields.
 */
export type TablePast = { said?: SaidRows[]; recent?: Row[] };

/**
 * The LLM's rows made right where the transcript can tell: text values cleaned, name fields cut to their noun phrase,
 * repeated takes folded. Every number stays as the model returned it.
 */
export function polishRows(transcript: string, fields: Field[], rows: Row[], past: TablePast = {}): Row[] {
  return collapseRepeats(transcript, nameFields(fields, cleanTextFields(fields, rows), past.said, past.recent, transcript));
}

// ---------- values the model dropped ----------

/**
 * The value the record builder placed from what the entry said, kept when the model's one row holds no number at all
 * ("put <amount> into <a goal>" read with every money field empty): the model may leave out a value it was not shown,
 * never one the entry says. Several rows, or a row with any number, are the model's reading and stay as they are.
 */
export function keepPlaced(fields: Field[], rows: Row[], built: Row): Row[] {
  if (rows.length !== 1) return rows;
  const nums = fields.filter(numeric);
  if (nums.some((f) => rows[0][f.key] != null)) return rows;
  const placed = nums.filter((f) => typeof built[f.key] === "number" && Number.isFinite(built[f.key]));
  if (placed.length === 0) return rows;
  return [{ ...rows[0], ...Object.fromEntries(placed.map((f) => [f.key, built[f.key]])) }];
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

/**
 * The first take of an utterance that is one take said again ("<item> ten, <item> ten", "Paid 300 today. Paid 300
 * today."), as it was said (its case and inner punctuation kept); the utterance itself otherwise. A take is at least two
 * words and one of them has letters, so "ten ten" or "one one" (a number said twice) is left alone. Read before the
 * values are parsed, so the repeated number is not taken for a second value (a second item, a second money field).
 */
export function oneTake(transcript: string): string {
  const toks: { word: string; end: number }[] = [];
  const re = /\S+/g;
  for (let m = re.exec(transcript); m; m = re.exec(transcript)) {
    const word = normalizeTranscript(m[0]);
    if (word) for (const w of word.split(" ")) toks.push({ word: w, end: m.index + m[0].length });
  }
  const take = period(toks.map((t) => t.word));
  if (take.length === toks.length || take.length < 2 || !take.some((w) => /\p{L}/u.test(w))) return transcript;
  // The take must end at a token boundary of the original (a word split by normalising stays whole).
  if (toks[take.length - 1].end === toks[take.length]?.end) return transcript;
  return transcript.slice(0, toks[take.length - 1].end).replace(/[\s,;:.!?-]+$/u, "").trim() || transcript;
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

// ---------- resent captures ----------

/**
 * Whether two transcripts are the same entry sent again (a double tap on Send, the same text submitted twice): the same
 * words once case, punctuation and hesitations are gone. Nothing looser: a near-identical entry a minute later is as
 * likely a second entry the person meant (another set of the same exercise, another glass of water, another latte
 * sold), so it is saved. Never for an empty transcript.
 */
export function sameEntry(a: string, b: string): boolean {
  const na = normalizeTranscript(a);
  return na !== "" && na === normalizeTranscript(b);
}

// ---------- decimals lost by speech-to-text ----------

export type DecimalFix = { field: string; from: number; to: number; digits?: number };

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
 * one whose cents reading would itself be unusual. Returns the rows (with the hundredths reading) and what was changed.
 * A real large amount ("rent 1850", a new phone) passes the same test, so a change here is only ever a second reading:
 * the pipeline holds the entry and asks which one (held-reason.ts amountQuestion).
 *
 * A money field's minor unit is its currency's (the field's own, else `currency`, the tenant's): thousandths for KWD,
 * none for JPY, so a field in a currency with no minor unit is never read this way. Other numbers read as hundredths.
 */
export function recoverDecimals(fields: Field[], rows: Row[], transcript: string, history: Record<string, number[]>, minHistory = 5, currency?: string): { rows: Row[]; fixes: DecimalFix[] } {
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
      const factor = f.type === "currency" ? minorFactor(f.options?.currency || currency) : 100;
      if (factor <= 1) continue;
      const cents = Math.round(v) / factor;
      if (v > 10 * p90 && cents >= p10 / 3 && cents <= p90 * 3) {
        row = { ...row, [f.key]: cents };
        // The currency's decimals when not two (KWD 1.299), so the question shows the reading as it was made.
        fixes.push({ field: f.key, from: v, to: cents, ...(factor !== 100 ? { digits: Math.round(Math.log10(factor)) } : {}) });
      }
    }
    return row;
  });
  return { rows: out, fixes };
}
