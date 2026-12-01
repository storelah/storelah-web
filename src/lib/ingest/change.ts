/**
 * A spoken change to one entry (round 76; founder, 1 Dec), without the model calls or the database, so each rule is
 * tested on its own (agent/tests/capture-edit-refused.test.ts). The pipeline (src/lib/ai/pipeline.ts changeEntry,
 * findEntry) glues them together:
 *
 *   changeable      the fields a spoken change may set: values only (a name, an amount, a date, a time, a choice such as
 *                   a priority or a category, a note), never done (a yes/no field) and never a place
 *   changeRequest   CHANGE's system prompt, user prompt and JSON schema: the entry's values, what was said about it
 *                   before (its captures of the last 7 days) and the new words; the answer holds only the fields to change
 *   changedValues   CHANGE's answer against the entry: the fields that really change, before and after, and the new
 *                   numbers the words never said (held back, never rewritten: verify.ts's rule)
 *   pickRequest     PICK's prompt and schema: which of the candidates the words are about
 *   pickedEntry     PICK's keys back to entries: only keys from the list, the newest when several match
 */
import type { Field } from "@/lib/db/schema";
import { currencyName } from "@/lib/registry/fields";
import { monthFirst } from "@storelah/shared/capture/locale";
import { changeSystemPrompt } from "@/prompts/PROMPTS-INGEST-DATA/CHANGE/system";
import { changeUserPrompt } from "@/prompts/PROMPTS-INGEST-DATA/CHANGE/user";
import { PICK_SYSTEM_PROMPT } from "@/prompts/PROMPTS-INGEST-DATA/PICK/system";
import { pickUserPrompt, type PickCandidate } from "@/prompts/PROMPTS-INGEST-DATA/PICK/user";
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

/** The request CHANGE sends: the fields it may set (each with its context) and an answer holding only the ones to change. */
export function changeRequest(
  table: { label: string; description: string; fields: Field[] },
  values: Row,
  said: readonly string[],
  transcript: string,
  now: string,
  locale: { currency: string; locale: string },
): { system: string; prompt: string; schema: Record<string, unknown> } {
  const fields = table.fields.filter(changeable);
  const props: Record<string, unknown> = {};
  for (const f of fields) {
    const choices = f.type === "select" ? (f.options.choices ?? []).map((c) => c.value) : [];
    // null is allowed (a model that leaves a field null means no change to it; changedValues drops it).
    const base = f.type === "number" || f.type === "currency" ? { type: ["number", "null"] } : choices.length ? { enum: [...choices, null] } : { type: ["string", "null"] };
    props[f.key] = { ...base, description: `${f.label}. ${f.description}` };
  }
  const schema = {
    type: "object",
    properties: { changes: { type: "object", properties: props, additionalProperties: false } },
    required: ["changes"],
    additionalProperties: false,
  };
  return {
    system: changeSystemPrompt(now, { timeZone: ENTRY_TZ, currency: locale.currency, currencyName: currencyName(locale.currency, locale.locale), monthFirst: monthFirst(locale.locale) }),
    prompt: changeUserPrompt({ ...table, fields }, values, said, transcript, { currency: locale.currency, locale: locale.locale }),
    schema,
  };
}

/** What a change does to one entry: the fields that change, their values before and after, and any number never said. */
export type ChangedValues = { before: Row; after: Row; unsaid: string[] };

const same = (a: unknown, b: unknown) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-9 : String(a ?? "") === String(b ?? ""));

/**
 * CHANGE's answer against the entry as it is: only fields it may set, with a value (a spoken change never clears one)
 * that differs from the entry's. A new number (a number or money field) must be one the words said (a parsed amount or
 * number, or its digits as written): one that is not is listed in `unsaid` and the change is held back by the caller,
 * never rewritten (the founder's rule: trust the model, hold rather than fix). Text is trimmed; nothing else is touched.
 */
export function changedValues(fields: readonly Field[], entry: Row, changes: Row, transcript: string, parsed: Pick<ParsedValues, "candidates">): ChangedValues {
  const before: Row = {};
  const after: Row = {};
  const unsaid: string[] = [];
  for (const f of fields) {
    if (!changeable(f) || !(f.key in changes)) continue;
    let v = changes[f.key];
    if (typeof v === "string") v = v.trim();
    if (v === null || v === undefined || v === "") continue;
    if (same(v, entry[f.key])) continue;
    if ((f.type === "number" || f.type === "currency") && !saidNumber(Number(v), transcript, parsed)) unsaid.push(f.key);
    before[f.key] = entry[f.key] ?? null;
    after[f.key] = v;
  }
  return { before, after, unsaid };
}

/** Whether `n` is a number the words said: a parsed amount, number or quantity, or its digits as written. */
export function saidNumber(n: number, transcript: string, parsed: Pick<ParsedValues, "candidates">): boolean {
  if (!Number.isFinite(n)) return false;
  const read = parsed.candidates.some((c) => c.role !== "date" && c.role !== "datetime" && typeof c.value === "number" && Math.abs(Math.abs(c.value) - Math.abs(n)) < 1e-9);
  if (read) return true;
  const digits = String(Math.abs(n));
  return new RegExp(`(^|[^\\d.])${digits.replace(".", "\\.")}(?![\\d])`).test(transcript.replace(/,(?=\d{3}\b)/g, ""));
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
