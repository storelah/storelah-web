/**
 * EXTRACT's part of a capture, without the model call itself (the pipeline passes it in), so each step is tested on its
 * own (agent/tests/capture-extract.test.ts). Every capture is read by EXTRACT: no rule builds or edits a row. The model
 * gets the transcript as it was heard or typed and each field's context, and its rows are stored as it returned them,
 * through validation of their types only.
 *
 *   extractRequest   the system prompt, the user prompt and the JSON schema EXTRACT is sent for one table
 *   withContexts     a table's fields with a context for every one: ensureFieldContexts only when one is blank
 *   speculate        EXTRACT started on the pre-decision guess, in parallel with DECIDE
 *   readOnWinner     the speculative reading when DECIDE chose the guess (read once more when it failed), else a
 *                    fresh one on the winner
 *   readEntry        the reading checked for its numbers (verify.ts), asked once more when flagged
 *   unreadHold       an entry EXTRACT could not read (a model failure): held in its table, every field empty
 */
import type { Field } from "@/lib/db/schema";
import { currencyName, isNoteLike } from "@/lib/registry/fields";
import { monthFirst } from "@storelah/shared/capture/locale";
import { UNREAD_NOTE } from "@storelah/shared/capture/held-reason";
import { InvalidModelOutputError } from "@/lib/ai/model-output";
import { extractSystemPrompt } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/system";
import { extractUserPrompt } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/user";
import { ENTRY_TZ } from "./record";
import { checkedReading, numberCheckNote, type NumberCheckRecord, type NumberFlag } from "./verify";

type Row = Record<string, unknown>;

/** One EXTRACT reading: its rows as the model returned them, how long it took and how many model turns (2 = repaired). */
export type ExtractRead = { entries: Row[]; ms: number; attempts: number };

/** What EXTRACT reads of a table: its name, description and fields (each with its context, `description`). */
export type ExtractTable = { id: string; label: string; description: string; fields: Field[] };

/** The request EXTRACT sends for one table: `system`, `prompt` (the table, its fields, the entry, the reference) and the reply's JSON `schema`. */
export type ExtractRequest = { system: string; prompt: string; schema: Record<string, unknown> };

/**
 * A field as its schema property describes it to EXTRACT and CHANGE: its label, then its context. Round 93: a text
 * field's ends by saying its numbers are digits, as the model weighs these lines beside each value (a note kept "six
 * eight six six eight" in words while only the system prompt said so); a clock field's says its hours and minutes.
 * Round 97: a note's says it may be laid out with the note's marks, its words kept (the system prompt's NOTE_MARKS).
 */
export function fieldBrief(f: Pick<Field, "key" | "label" | "description" | "type" | "options">): string {
  const context = `${f.label}. ${f.description}`.trim();
  if (f.type !== "text") return context;
  const end = /[.!?]$/.test(context) ? "" : ".";
  if (f.options.clock) return `${context}${end} The hour 00 to 23 and the minutes 00 to 59.`;
  const digits = "Every number in it in digits, digit words said one by one written together as one number.";
  return `${context}${end} ${digits}${isNoteLike(f) ? " A note: the person's words, laid out with the note marks when they list or stress things, never a word added, dropped or moved." : ""}`;
}

/**
 * The request for one table. The transcript goes in as it is, and every field is described twice over: in the user
 * prompt (describeFields) and in its JSON schema property (fieldBrief), so the model fills each field per its context. `context`: the person's earlier entries in this table (memory.ts extractContext), or the
 * number re-check's note.
 */
export function extractRequest(
  transcript: string,
  collection: Pick<ExtractTable, "label" | "description" | "fields">,
  now: string,
  locale: { currency: string; locale: string },
  context?: string | null,
): ExtractRequest {
  const props: Record<string, unknown> = {};
  for (const f of collection.fields) {
    const choices = f.type === "select" ? (f.options.choices ?? []).map((c) => c.value) : [];
    const base =
      f.type === "number" || f.type === "currency"
        ? { type: ["number", "null"] }
        : f.type === "boolean"
          ? { type: ["boolean", "null"] }
          : choices.length
            ? { enum: [...choices, null] }
            : { type: ["string", "null"] };
    // A place is extracted as the words said; validateRecord stores it as { label }, and the device's coordinates are
    // attached afterwards only when it is the same place (src/lib/ingest/locate.ts).
    const place = f.type === "location" ? " The place as the person named it; null unless a place was said. Never guess one." : "";
    props[f.key] = { ...base, description: `${fieldBrief(f)}${place}` };
  }
  const entry = { type: "object", properties: props, required: collection.fields.map((f) => f.key), additionalProperties: false };
  const schema = { type: "object", properties: { entries: { type: "array", minItems: 1, items: entry } }, required: ["entries"], additionalProperties: false };
  const user = extractUserPrompt(collection, transcript, { currency: locale.currency, locale: locale.locale });
  return {
    system: extractSystemPrompt(now, { timeZone: ENTRY_TZ, currency: locale.currency, currencyName: currencyName(locale.currency, locale.locale), monthFirst: monthFirst(locale.locale) }),
    prompt: context ? `${user}\n\n${context}` : user,
    schema,
  };
}

/** Whether any of the fields has no context yet (a field from before the context was mandatory). */
export const hasBlankContext = (fields: readonly Pick<Field, "description">[]) => fields.some((f) => !f.description?.trim());

const toError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/** How long a capture waits for a table's missing field contexts before it reads the table without them (ms). */
export const FIELD_CONTEXT_WAIT_MS = 1500;

/** The fields with every blank context read as the field's label: what EXTRACT gets while a context is not written yet. */
export const labelContexts = <F extends Pick<Field, "label" | "description">>(fields: F[]): F[] =>
  fields.map((f) => (f.description?.trim() ? f : { ...f, description: f.label.trim() || "Value" }));

/**
 * The table with a context for every field. The common case (every field has one) is a check of the in-memory schema
 * and no call at all; otherwise `ensure` (field-context.ts ensureFieldContexts) writes the missing ones and its fields
 * are used, or the table as it is when it returns none (the table is gone). `waitMs` bounds the wait (a capture's
 * critical path): past it, or when `ensure` fails, a blank context reads as the field's label and the writer goes on in
 * the background, so the next capture finds its line stored.
 */
export async function withContexts<C extends { id: string; fields: Field[] }>(
  col: C,
  ensure: (collectionId: string) => Promise<Field[]>,
  waitMs?: number,
): Promise<C> {
  if (!hasBlankContext(col.fields)) return col;
  const labelled = { ...col, fields: labelContexts(col.fields) };
  const writing = ensure(col.id);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fields = await Promise.race([
    writing.catch((e: unknown) => {
      console.warn(`[capture] field contexts not written: ${toError(e).name}`);
      return null;
    }),
    ...(waitMs != null ? [new Promise<null>((ok) => (timer = setTimeout(() => ok(null), waitMs)))] : []),
  ]);
  clearTimeout(timer);
  if (fields === null) return labelled;
  return fields.length ? { ...col, fields: labelContexts(fields) } : col;
}

/** EXTRACT started on the pre-decision guess: the table and its reading (an error is kept, not thrown, until it is used). */
export type Speculation<C> = { table: C; result: Promise<ExtractRead | Error> };

/** Starts EXTRACT on `guess` at once, so it runs while DECIDE does. None without a guess. */
export function speculate<C extends { id: string }>(guess: C | null, read: (col: C) => Promise<ExtractRead>): Speculation<C> | null {
  if (!guess) return null;
  return { table: guess, result: read(guess).catch(toError) };
}

/**
 * The reading for the table DECIDE chose: the speculative one when it ran on that table (`llm-speculative`), else a
 * fresh EXTRACT on the winner (`llm`), the speculative one then discarded (its cost is paid, its latency is not on the
 * critical path). A speculative reading of the winner that failed (a provider error or an unusable answer) is read once
 * more on the winner (`retried`), so the capture's own rules (throw, or hold unread) apply to a reading made for it.
 */
export async function readOnWinner<C extends { id: string }>(
  winner: C,
  spec: Speculation<C> | null,
  read: (col: C) => Promise<ExtractRead>,
): Promise<{ first: ExtractRead | Error; path: "llm-speculative" | "llm"; discarded: boolean; retried: boolean }> {
  if (spec && spec.table.id === winner.id) {
    const got = await spec.result;
    if (!(got instanceof Error)) return { first: got, path: "llm-speculative", discarded: false, retried: false };
    console.warn(`[capture] the speculative reading of the winner failed (${got.name}); reading it once more`);
    return { first: await read(winner).catch(toError), path: "llm", discarded: false, retried: true };
  }
  return { first: await read(winner).catch(toError), path: "llm", discarded: !!spec, retried: false };
}

/** What became of EXTRACT's reading of an entry. */
export type EntryReading =
  | {
      read: true;
      /** The rows to store: the second reading's when the number check asked again, else the first's, never edited. */
      rows: Row[];
      /** The reading the rows come from. */
      extracted: ExtractRead;
      /** The number check's record (decision.numberCheck); null when the first reading was not flagged. */
      numbers: NumberCheckRecord | null;
      attempts: number;
      ms: number;
      recheckMs: number;
    }
  | { read: false };

/**
 * EXTRACT's reading checked for its numbers. A provider error (an outage, a timeout, a refused key) is thrown, so the
 * capture job retries the capture. An answer that failed its schema after the repair turn is no reading (`read:
 * false`): the pipeline holds the entry (unreadHold). A reading whose numbers look wrong (`check`, verify.ts
 * numberCheck) is asked for once more, by the same EXTRACT call, with the flagged values listed back (`again`, given
 * numberCheckNote's text); when that one looks wrong too, or fails, the rows are kept as the model read them and the
 * record says `held`.
 */
export async function readEntry(
  first: ExtractRead | Error,
  check: (rows: Row[]) => NumberFlag[],
  again: (note: string) => Promise<ExtractRead>,
): Promise<EntryReading> {
  if (first instanceof Error) {
    if (first instanceof InvalidModelOutputError) return { read: false };
    throw first;
  }
  let second: ExtractRead | null = null;
  const checked = await checkedReading(check, first.entries, async (flags) => {
    second = await again(numberCheckNote(flags)).catch((e: unknown) => {
      console.warn(`[capture] number re-check failed: ${toError(e).name}`);
      return null;
    });
    return second?.entries ?? null;
  });
  const recheck = second as ExtractRead | null;
  return {
    read: true,
    rows: checked.rows,
    extracted: recheck ?? first,
    numbers: checked.record,
    attempts: first.attempts + (checked.record ? (recheck?.attempts ?? 1) : 0),
    ms: first.ms + (recheck?.ms ?? 0),
    recheckMs: recheck?.ms ?? 0,
  };
}

/**
 * An entry EXTRACT could not read (a model failure: an answer that still failed its schema after the repair turn, or
 * the job's last attempt failing): held in its table with every field empty, `decision.unfilled: "extract_failed"`,
 * and the note the apps show over its empty fields (UNREAD_NOTE). Never a guessed row. A valid answer that holds
 * nothing is not this: the pipeline's nothing-to-save rules decide it.
 */
export function unreadHold(decision: Record<string, unknown>) {
  return { status: "needs_confirmation" as const, decision: { ...decision, unfilled: "extract_failed" as const }, entries: [] as Row[], error: UNREAD_NOTE };
}
