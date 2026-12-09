/**
 * A spoken change to one entry (round 76; founder, 1 Dec), without the model calls or the database, so each rule is
 * tested on its own (agent/tests/capture-edit-refused.test.ts). The pipeline (src/lib/ai/pipeline.ts changeEntry,
 * findEntry) glues them together:
 *
 *   changeable      the fields a spoken change may set: values only (a name, an amount, a date, a time, a choice such as
 *                   a priority or a category, a note), never done (a yes/no field) and never a place
 *   doneKeys        the fields that say an entry is done by its app's cards, whatever their type (an Upcoming card's
 *                   status select, a to-do's flag and when it was done): never set by a spoken change either
 *   changeRequest   CHANGE's system prompt, user prompt and JSON schema: the entry's values, what was said about it
 *                   before (its captures of the last 7 days) and the new words; the answer holds only the fields to change,
 *                   and whether the words ask to rename the entry (`rename`, when its table names it by a field)
 *   nameField       the field an entry is called by: its preview's title
 *   renamedOnly     the answer's changes without a new name the words didn't ask for (founder, 6 Dec)
 *   changedValues   CHANGE's answer against the entry: the fields that really change, before and after, and the new
 *                   numbers and times the words never said, outside the words that point at the entry (held back, never
 *                   rewritten: verify.ts's rule)
 *   pickRequest     PICK's prompt and schema: which of the candidates the words are about
 *   pickedEntry     PICK's keys back to entries: only keys from the list, the newest when several match
 */
import type { Field } from "@/lib/db/schema";
import { currencyName } from "@/lib/registry/fields";
import { monthFirst } from "@storelah/shared/capture/locale";
import { noteBlocks } from "@storelah/shared/notes/rich";
import { tableDataOf } from "@storelah/shared/templates/data-view";
import { changeSystemPrompt } from "@/prompts/PROMPTS-INGEST-DATA/CHANGE/system";
import { changeUserPrompt } from "@/prompts/PROMPTS-INGEST-DATA/CHANGE/user";
import { PICK_SYSTEM_PROMPT } from "@/prompts/PROMPTS-INGEST-DATA/PICK/system";
import { pickUserPrompt, type PickCandidate } from "@/prompts/PROMPTS-INGEST-DATA/PICK/user";
import { digitRuns, wordNumber } from "./parse";
import { fieldBrief } from "./read-entry";
import { ENTRY_TZ } from "./record";
import type { ParsedValues } from "./types";

type Row = Record<string, unknown>;

/** How far back the context of what was said about an entry reaches (founder, 1 Dec: a context window; nothing is deleted). */
export const CHANGE_HISTORY_DAYS = 7;
/** At most this many earlier captures of the entry go to CHANGE as context, oldest first. */
export const CHANGE_HISTORY_MAX = 10;
/** How far back the dock mic looks for the entry a change is about (founder, 1 Dec). */
export const CHANGE_LOOKUP_DAYS = 30;
/**
 * The newest entries of each of the tables DECIDE ranked first that PICK sees (and of each locked table, whatever their
 * age), and the most it sees of the open tables in all: the locked tables' rows come on top (pipeline.ts findEntry).
 */
export const PICK_PER_TABLE = 10;
export const PICK_MAX = 30;

const CHANGEABLE = new Set(["text", "number", "currency", "date", "datetime", "select"]);

/** The fields a spoken change may set: values only. Never a yes/no field (a to-do's done), never a place. */
export const changeable = (f: Pick<Field, "type">) => CHANGEABLE.has(f.type);

/**
 * The fields of `table` that say one of its entries is done, by its app's cards and its preview (records/mark-done.ts):
 * an Upcoming card's status select (`statusField`, when it names a `doneValue`: "Paid", "Taken"), a to-do widget's or
 * card's flag (`doneField`) and when it was done (`doneAtField`), and the preview's tick (`data.<table>.view.tick`). A
 * spoken change never sets them, whatever their type, so "never done" holds for every table (founder, 1 Dec). A card
 * that names another table is that table's; one that names none counts for every table of its app.
 */
export function doneKeys(cards: readonly { config: unknown }[], appConfig: unknown, table: string): Set<string> {
  const keys = new Set<string>();
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  for (const card of cards) {
    const cfg = (card.config ?? {}) as Record<string, unknown>;
    if (str(cfg.collection) && cfg.collection !== table) continue;
    const status = str(cfg.statusField);
    if (status && cfg.doneValue != null && cfg.doneValue !== "") keys.add(status);
    for (const k of [str(cfg.doneField), str(cfg.doneAtField)]) if (k) keys.add(k);
  }
  const tick = str((tableDataOf(appConfig)[table] as { view?: { tick?: unknown } } | undefined)?.view?.tick);
  if (tick) keys.add(tick);
  return keys;
}

/** The field an entry of `table` is called by: its preview's title (`data.<table>.view.title`), else none. */
export function nameField(appConfig: unknown, table: string): string | null {
  const title = tableDataOf(appConfig)[table]?.view?.title;
  return typeof title === "string" && title ? title : null;
}

/**
 * The request CHANGE sends: the fields it may set (each with its context) and an answer holding only the ones to change.
 * With `name`, the field the entry is called by (nameField), the answer also says whether the words ask to rename it
 * (`rename`): renamedOnly keeps a new name only then.
 */
export function changeRequest(
  table: { label: string; description: string; fields: Field[] },
  values: Row,
  said: readonly string[],
  transcript: string,
  now: string,
  locale: { currency: string; locale: string },
  name: string | null = null,
): { system: string; prompt: string; schema: Record<string, unknown> } {
  const fields = table.fields.filter(changeable);
  const props: Record<string, unknown> = {};
  for (const f of fields) {
    const choices = f.type === "select" ? (f.options.choices ?? []).map((c) => c.value) : [];
    // null is allowed (a model that leaves a field null means no change to it; changedValues drops it).
    const base = f.type === "number" || f.type === "currency" ? { type: ["number", "null"] } : choices.length ? { enum: [...choices, null] } : { type: ["string", "null"] };
    props[f.key] = { ...base, description: fieldBrief(f) };
  }
  const named = fields.find((f) => f.key === name);
  const rename = named
    ? { rename: { type: "boolean", description: `Whether the new words ask to rename the entry, giving its ${named.label} a new value: false when they only say which entry it is.` } }
    : {};
  // The rename question comes first, so it is answered before any field is changed.
  const schema = {
    type: "object",
    properties: { ...rename, changes: { type: "object", properties: props, additionalProperties: false } },
    required: named ? ["rename", "changes"] : ["changes"],
    additionalProperties: false,
  };
  return {
    system: changeSystemPrompt(now, { timeZone: ENTRY_TZ, currency: locale.currency, currencyName: currencyName(locale.currency, locale.locale), monthFirst: monthFirst(locale.locale) }),
    prompt: changeUserPrompt({ ...table, fields }, values, said, transcript, { currency: locale.currency, locale: locale.locale }),
    schema,
  };
}

/**
 * CHANGE's answer without a new value for the entry's name (`name`, nameField) unless the answer says the words ask to
 * rename it (founder, 6 Dec): words that only point at the entry, however they were heard ("T P I thirty thirty two"),
 * never become its name, while a correction of what it is ("it was ...", "I meant ...") asks for one. Nothing is
 * written in its place.
 */
export function renamedOnly(answer: { changes?: Row | null; rename?: boolean }, name: string | null): Row {
  const changes = answer.changes ?? {};
  if (!name || answer.rename === true || !(name in changes)) return changes;
  return Object.fromEntries(Object.entries(changes).filter(([k]) => k !== name));
}

/** What a change does to one entry: the fields that change, their values before and after, and any number never said. */
export type ChangedValues = { before: Row; after: Row; unsaid: string[] };

/** A time of day as stored: a datetime's "THH:MM", or a text field's "HH:MM" (To-do's time) that can be on a clock. */
const timeOf = (v: unknown, type: string): [number, number] | null => {
  if (typeof v !== "string") return null;
  const m = type === "datetime" ? /T(\d{2}):(\d{2})/.exec(v) : /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/.exec(v);
  return m ? [Number(m[1]), Number(m[2])] : null;
};

/**
 * Text as a change compares it (round 93): lower case, without spaces or punctuation (a point, comma or colon between
 * digits stays), its number words as digits ("thirty two" is 32, "six eight" 68), so "T P I thirty two" and "TPI 32"
 * are one value. Only compared, never stored.
 */
function plainText(s: string): string {
  const out: string[] = [];
  let tens = false;
  for (const token of s.toLowerCase().match(/[\p{L}\p{N}]+|(?<=\p{N})[.,:](?=\p{N})/gu) ?? []) {
    const n = wordNumber(token);
    if (n !== null && n < 10 && tens) out[out.length - 1] = String(Number(out[out.length - 1]) + n);
    else out.push(n === null ? token : String(n));
    tens = n !== null && n >= 20 && n % 10 === 0;
  }
  return out.join("");
}

/**
 * A text's layout as a note's marks give it (round 97, notes/rich.ts): each line with words, a paragraph, bullet or
 * number, and the marks along its words ("ul:b,-" a bullet whose bold words come before plain ones; punctuation on its
 * own is no word). Words aside, so text with the same words laid out another way ("- Book the venue" for "book the
 * venue") reads differently here.
 */
function layoutOf(s: string): string {
  return noteBlocks(s)
    .map((b) => {
      const marks = b.runs.filter((r) => /[\p{L}\p{N}]/u.test(r.text)).map((r) => `${r.bold ? "b" : ""}${r.italic ? "i" : ""}${r.underline ? "u" : ""}` || "-");
      return marks.length ? `${b.kind}:${marks.filter((m, i) => m !== marks[i - 1]).join(",")}` : "";
    })
    .filter(Boolean)
    .join("|");
}

/**
 * Whether a change leaves a value as it is: a number within rounding, text however it is worded (plainText) when it is
 * laid out the same: a note given its marks (a list, a bold fact) with the same words is a change (round 97).
 */
const same = (a: unknown, b: unknown, type: string) =>
  typeof a === "number" && typeof b === "number"
    ? Math.abs(a - b) < 1e-9
    : type === "text" && typeof a === "string" && typeof b === "string"
      ? plainText(a) === plainText(b) && layoutOf(a) === layoutOf(b)
      : String(a ?? "") === String(b ?? "");

/**
 * CHANGE's answer against the entry as it is: only fields it may set, with a value (a spoken change never clears one)
 * that differs from the entry's. A new number (a number or money field) must be one the words said as a new value
 * (saidNumber), and so must a new time of day (a datetime's, or a text field's "HH:MM": saidTime): one that is not is
 * listed in `unsaid` and the change is held back by the caller, never rewritten (the founder's rule: trust the model,
 * hold rather than fix). `found`: the dock mic found the entry by these words (PICK), so a number the entry already
 * holds pointed at it and is no new value. Text is trimmed, and text that only words the same value another way (case,
 * spacing, punctuation, number words for its digits: round 93) is no change; nothing else is touched.
 */
export function changedValues(fields: readonly Field[], entry: Row, changes: Row, transcript: string, parsed: Pick<ParsedValues, "candidates">, found = false): ChangedValues {
  const before: Row = {};
  const after: Row = {};
  const unsaid: string[] = [];
  for (const f of fields) {
    if (!changeable(f) || !(f.key in changes)) continue;
    let v = changes[f.key];
    if (typeof v === "string") v = v.trim();
    if (v === null || v === undefined || v === "") continue;
    if (same(v, entry[f.key], f.type)) continue;
    const identifying = found ? heldNumbers(fields, entry) : [];
    if ((f.type === "number" || f.type === "currency") && !saidNumber(Number(v), transcript, parsed, identifying)) unsaid.push(f.key);
    const time = timeOf(v, f.type);
    const was = timeOf(entry[f.key], f.type);
    if (time && (!was || was[0] !== time[0] || was[1] !== time[1]) && !saidTime(time, transcript, parsed)) unsaid.push(f.key);
    before[f.key] = entry[f.key] ?? null;
    after[f.key] = v;
  }
  return { before, after, unsaid };
}

/** The numbers an entry holds already (its number and money values): words that say them point at it. */
function heldNumbers(fields: readonly Field[], entry: Row): number[] {
  return fields.filter((f) => f.type === "number" || f.type === "currency").flatMap((f) => (typeof entry[f.key] === "number" ? [Math.abs(entry[f.key] as number)] : []));
}

/**
 * The words with what points at a day blanked out, so its digits are never read as a new value: every date or time the
 * parser read, an ordinal day ("the 12th") and a day said after "on" ("on the 12"). Same length, so spans still match.
 */
function withoutDays(transcript: string, parsed: Pick<ParsedValues, "candidates">): string {
  let out = transcript;
  const blank = (from: number, to: number) => (out = out.slice(0, from) + " ".repeat(Math.max(0, to - from)) + out.slice(to));
  for (const c of parsed.candidates) if (c.role === "date" || c.role === "datetime") blank(c.span[0], c.span[1]);
  out = out.replace(/\b\d{1,2}(st|nd|rd|th)\b/gi, (m) => " ".repeat(m.length));
  out = out.replace(/\bon\s+(the\s+)?\d{1,2}\b/gi, (m) => " ".repeat(m.length));
  return out;
}

const sameNumber = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) < 1e-9;

/**
 * Whether `n` is a number the words said as a new value: a parsed amount (said with its currency, "RM15") always; any
 * other parsed number or quantity, a run of single digits ("three four eight" = 348, never "five six": digitRuns), or
 * its digits as written, only outside the words that point at the entry (a date, a day: withoutDays) and only when it
 * is none of the numbers the entry holds already (`identifying`, for a change found by its words). Never a rewrite: a
 * number that is not said holds the change.
 */
export function saidNumber(n: number, transcript: string, parsed: Pick<ParsedValues, "candidates">, identifying: readonly number[] = []): boolean {
  if (!Number.isFinite(n)) return false;
  if (parsed.candidates.some((c) => c.role === "amount" && typeof c.value === "number" && sameNumber(c.value, n))) return true;
  if (identifying.some((x) => sameNumber(x, n))) return false;
  const words = withoutDays(transcript, parsed);
  const read = parsed.candidates.some((c) => (c.role === "number" || c.role === "quantity") && typeof c.value === "number" && sameNumber(c.value, n) && words.slice(c.span[0], c.span[1]).trim() !== "");
  if (read || digitRuns(words, parsed).some((r) => sameNumber(r.value, n))) return true;
  const digits = String(Math.abs(n));
  return new RegExp(`(^|[^\\d.])${digits.replace(".", "\\.")}(?![\\d])`).test(words.replace(/,(?=\d{3}\b)/g, ""));
}

/**
 * Whether a time of day (`[hour, minute]`) is one the words said: a time the parser read ("3pm", "9:30"), or its hour
 * as written, in 24 or 12 hours, with its minutes when they aren't on the hour ("at 15", "9.30"). Never a rewrite.
 */
export function saidTime([h, m]: [number, number], transcript: string, parsed: Pick<ParsedValues, "candidates">): boolean {
  const read = parsed.candidates.some((c) => {
    if (c.role !== "datetime" || typeof c.value !== "string") return false;
    const t = /T(\d{2}):(\d{2})/.exec(c.value);
    return !!t && Number(t[1]) === h && Number(t[2]) === m;
  });
  if (read) return true;
  const hours = [...new Set([h, h % 12 === 0 ? 12 : h % 12])].join("|");
  const minutes = m === 0 ? "(?:[:.]00)?" : `[:.]${String(m).padStart(2, "0")}`;
  return new RegExp(`(^|[^\\d.])0?(?:${hours})${minutes}(?![\\d])`).test(transcript);
}

/** One of the person's entries offered to PICK: its id, table, app, when it was added, and its values. */
export type EntryCandidate = { id: string; collectionId: string; table: string; app: string; createdAt: Date; data: Row; fields: readonly Pick<Field, "key" | "label" | "type">[] };

/** PICK's request: each candidate under a short key ("e1"), so only keys from the list can come back. */
export function pickRequest(candidates: readonly EntryCandidate[], transcript: string): { system: string; prompt: string; schema: Record<string, unknown>; keys: string[] } {
  const keys = candidates.map((_, i) => `e${i + 1}`);
  const listed: PickCandidate[] = candidates.map((c, i) => ({
    key: keys[i],
    table: c.table,
    app: c.app,
    added: c.createdAt.toISOString().slice(0, 10),
    values: c.fields.filter((f) => c.data[f.key] != null && c.data[f.key] !== "" && f.type !== "location").map((f) => [f.label, c.data[f.key]] as [string, unknown]),
  }));
  const schema = {
    type: "object",
    properties: { matches: { type: "array", items: { enum: keys } } },
    required: ["matches"],
    additionalProperties: false,
  };
  return { system: PICK_SYSTEM_PROMPT, prompt: pickUserPrompt(listed, transcript), schema, keys };
}

/** PICK's keys back to their entries: only keys it was given; the newest (added last) when several match; null for none. */
export function pickedEntry<C extends Pick<EntryCandidate, "createdAt">>(candidates: readonly C[], matches: readonly string[]): C | null {
  const picked = [...new Set(matches)].flatMap((k) => {
    const i = /^e(\d+)$/.exec(k) ? Number(k.slice(1)) - 1 : -1;
    return i >= 0 && i < candidates.length ? [candidates[i]] : [];
  });
  return picked.reduce<C | null>((newest, c) => (!newest || c.createdAt.getTime() > newest.createdAt.getTime() ? c : newest), null);
}
