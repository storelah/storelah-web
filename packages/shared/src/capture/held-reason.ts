/**
 * Why a capture is held (status needs_confirmation), in plain words, from what its `decision` recorded. Two writers
 * hold a capture, for different reasons:
 *
 *  - the record button's pipeline (src/lib/ai/pipeline.ts): mostly because it is not sure where the entry goes
 *    (`decision.suggestions`). Either no table won but it looks like an entry anyway, or a table won under
 *    CAPTURE_HOLD_BELOW. Once a table won with confidence the entry is "routed" there and the card already said it
 *    was saved; if its values then cannot be filled in (nothing found, nothing valid, the LLM failing on every try,
 *    the table full) it is held in that table for its details (`decision.unfilled`) rather than dropped;
 *  - the voice agent (agent/router/decide.ts, `decision.agent`): when it asked which table ("Expenses or Workouts?",
 *    `candidateKeys`, its `alternatives` carrying their tables), or the table was clear but a detail was missing or
 *    unclear (`missing`, `question`: "How much was it?").
 *
 * So there are two kinds: "place" (pick an app; also older captures held before suggestions were stored) and
 * "missing" (answer the agent's question, or fill in a routed entry's details). A Notifications row words them
 * (logs/notification.ts, NOTIFICATION_STATUS).
 */
import type { FieldLike } from "../domain/dto";

/** The part of a capture its hold reason reads (a captures row on the server, a CaptureDTO in the apps). */
export type CaptureLike = { decision: unknown; collectionId: string | null; entries?: Record<string, unknown>[] | null };

/** Why a routed entry was held for its details (`decision.unfilled`, written by the pipeline and the job's give-up). */
export type Unfilled = "nothing_found" | "no_usable_values" | "extract_failed" | "table_full";
/** How a routed entry's hold reason starts (captures.error); the rest says what went wrong. */
export const UNFILLED_PREFIX = "Couldn't fill in the details.";
/**
 * What a capture that only named its app or table says when it fails (`decision.onlyPlace`: "To-dos", "Money", "the money
 * app", no value): there is nothing in it to save.
 */
export const ONLY_PLACE_ERROR = "That only named the app. Say what to add.";
/**
 * The mic only added until round 76 (the founder's decision of 10 Nov 2026): a capture meant to change something already
 * saved ended `failed` with `decision.editRefused` and these words. Older captures still read so, and an AI client's
 * log_entry still only adds (src/lib/mcp/write-tools.ts). Since 1 Dec the mic changes an entry's values itself
 * (`decision.changed`, below).
 */
export const EDIT_REFUSED = "The mic only adds. To change something, open it and edit it.";

/** What a capture that fits none of the person's apps says ("Blood pressure 120 over 80"): the phone asks where it goes. */
export const NO_PLACE_ERROR = "This did not match any of your apps.";

/**
 * A spoken change the mic did not make (`decision.changeRefused`), in words: what it could not find, a value it may not
 * change (done, delete), a number it did not hear, or the table's own rule. Nothing was changed.
 */
export const CHANGE_REFUSED = {
  /** No entry of the person's matched what was said. */
  notFound: "Couldn't find what to change. Open it and change it there.",
  /** It asked for no value the mic changes: ticking off or deleting, or nothing at all. */
  valuesOnly: "The mic changes names, amounts, dates, times and notes. To tick it off or delete it, open it.",
  /** A new number that was not said: held back rather than guessed (verify.ts's rule, never rewritten). */
  unsaid: "Couldn't hear the new number. Say it again, or open it and change it.",
  /** The entry is gone, or no longer the person's. */
  gone: "That entry is no longer there.",
  /** The table's write rule refuses it: an entry the app itself added (a salary row), which only the app changes. */
  policy: "This one is kept by the app. Open it to see what can change.",
  /** The new values break one of the table's rules (too long, not one of its choices, a negative amount). */
  invalid: "That change doesn't fit this entry. Open it and change it there.",
} as const;
export type ChangeRefusal = keyof typeof CHANGE_REFUSED;
/** A change aimed at a locked number (`change_locked`): nothing changed; the phone opens its Change step to confirm it. */
export const CHANGE_LOCKED = "Nothing changed yet. Check it and confirm.";

/**
 * A change made by voice (round 76; founder, 1 Dec): the entry, its table and app, and its values before and after, only
 * the fields that changed. `applied` false: aimed at a locked table (Expenses' commitments, the savings plan), so
 * nothing changed and the phone opens that number's own Change step with `after` filled in.
 */
export type ChangedEntry = {
  recordId: string;
  /** The entry's name as its rows show it, before the change (held-places.ts rowName): "Chicken rice", "Rent". */
  name: string;
  collectionId: string;
  table: string;
  app: string;
  appSlug: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  applied: boolean;
};

/**
 * How a capture ended, past its status, when that says more:
 *  - `edit_refused`: an older capture that meant a change while the mic only added;
 *  - `no_place`: it had words and fits none of the person's apps (failed); the phone asks "Where should this go?";
 *  - `changed`: it changed one entry's values (saved, `decision.changed`);
 *  - `change_locked`: it meant a change to a locked table's row (failed, `decision.changed.applied` false);
 *  - `change_refused`: it meant a change the mic did not make (failed, `decision.changeRefused`).
 */
export const CAPTURE_OUTCOMES = ["edit_refused", "no_place", "changed", "change_locked", "change_refused"] as const;
export type CaptureOutcome = (typeof CAPTURE_OUTCOMES)[number];

/** A capture's outcome (GET /api/captures/:id `outcome`), from its status and its decision; null for every other ending. */
export function captureOutcome(capture: { status: string; decision: unknown }): CaptureOutcome | null {
  const d = (capture.decision ?? {}) as Decision;
  if (capture.status === "saved" && d.changed?.applied) return "changed";
  if (capture.status !== "failed") return null;
  if (d.editRefused) return "edit_refused";
  if (d.changed && !d.changed.applied) return "change_locked";
  if (d.changeRefused) return "change_refused";
  return d.noPlace ? "no_place" : null;
}

/** The change a capture made or proposed (`decision.changed`), or null. */
export function changedEntry(capture: { decision: unknown }): ChangedEntry | null {
  const d = (capture.decision ?? {}) as Decision;
  return d.changed ?? null;
}

/** Whether a capture asked to change an entry rather than add one: memory, habits and calibration never learn from it. */
export function isChangeCapture(capture: { decision: unknown }): boolean {
  const d = (capture.decision ?? {}) as Decision;
  return !!(d.changed || d.changeRefused || d.editRefused);
}

/**
 * What a routed entry says when its details could not be read at all (`unfilled: "extract_failed"`: the LLM failed on
 * every attempt, so every field is empty), over "What should be saved?" and its empty fields.
 */
export const UNREAD_NOTE = "Couldn't read this one, fill it in.";

/**
 * A hold in a known table because its details could not be read (`decision.unfilled === "extract_failed"`): the entry
 * went to its table, but nothing of it was filled in. The Expo app opens its sheet by itself, as for an unclear app.
 */
export function unreadHold(capture: CaptureLike): boolean {
  const d = (capture.decision ?? {}) as Decision;
  return d.unfilled === "extract_failed" && !!capture.collectionId;
}

/**
 * Held to ask before it counts twice (`decision.repeatsAlready`, repeatsQuestion). Nothing is saved until the person
 * answers and nothing else asks them, so its sheet opens by itself, on the phone and on the web.
 */
export function repeatsHold(capture: CaptureLike): boolean {
  const d = (capture.decision ?? {}) as Decision;
  return !!d.repeatsAlready && !!capture.collectionId;
}

/**
 * A spoken whole number the pipeline also read as hundredths ("1299" heard, 12.99 the person's usual amount there):
 * `decision.decimalsRecovered`. Both readings are plausible, so the entry is held in its table with the hundredths
 * reading filled in and a question naming both. `digits`: the decimals of the field's currency when it has other than
 * two (3 for KWD's 1.299); older captures without it show at least two and every decimal `to` has.
 */
export type AmountReading = { field: string; from: number; to: number; digits?: number };

/**
 * The model's numbers looked wrong on its first reading and again when asked once more (`decision.numberCheck`, from
 * the pipeline's check, src/lib/ingest/verify.ts): `held` when the entry was held for the person to check them. The
 * values are kept as the model read them.
 */
export type NumberCheck = { kinds: string[]; held: boolean; still?: string[] };
/** The question a held entry with numbers to check asks. */
export const CHECK_AMOUNTS = "Check the amounts.";

/**
 * Money in named like a source the app adds by itself, in a pay month it comes in (`decision.repeatsAlready`, from the
 * pipeline's check, src/lib/money/repeats.ts): held to ask before it counts twice. `payday`: the source starts the pay
 * month (the salary).
 */
export type RepeatsAlready = { sourceId: string; name: string; payday: boolean };

/** Why a capture named like a repeating source is held: "Your salary is added by itself on payday. Add this one too?" */
export function repeatsQuestion(r: Pick<RepeatsAlready, "name" | "payday">): string {
  const name = r.name.trim();
  // "Salary" reads "salary"; a name that starts in capitals ("ASB") stays as it is.
  const said = /^\p{Lu}\p{Ll}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
  return `Your ${said} is added by itself ${r.payday ? "on payday" : "each month"}. Add this one too?`;
}

type Decision = {
  agent?: boolean;
  /** The decision said it means to change something already saved, with this probability: nothing was written. */
  editRefused?: { p: number };
  /** It fits none of the person's apps, and had words: the phone asks where it goes. */
  noPlace?: boolean;
  changed?: ChangedEntry;
  changeRefused?: { reason: ChangeRefusal };
  repeatsAlready?: RepeatsAlready;
  unfilled?: Unfilled;
  decimalsRecovered?: AmountReading[];
  numberCheck?: NumberCheck;
  /** Older captures: EXTRACT failed on an entry sent to it for its numbers, and the rule-built reading was held to check. */
  extractFailed?: boolean;
  reason?: string;
  suggestions?: { collectionId: string; appName: string; label: string; probability: number; entries?: Record<string, unknown>[] }[];
  alternatives?: { collectionId: string; tableKey: string; table: string; app: string; probability: number }[];
  candidateKeys?: string[];
  missing?: string[];
  question?: string;
};

export type HeldReason = { kind: "place" | "missing" };

/** A place a held capture offers, best first. `entries`: the entry as it would be saved there, when it was built. */
export type HeldPlace = { collectionId: string; appName: string; label: string; probability: number; entries?: Record<string, unknown>[] };

/** A table a held capture can be saved into (GET /api/captures/:id `places`): one definition, in the shared package. */
export type { HeldPlaceOption } from "../domain/dto";

/** "Money › Expenses", or just "Expenses" when the table is named like its app. */
export const placeName = (app: string, table: string) => (!app || app === table ? table : `${app} › ${table}`);

/**
 * The places a held capture offers, most likely first: the pipeline's suggestions, or the tables the voice agent asked
 * between; an older capture (no suggestions) offers the table it was held under. One per table (the pipeline can offer
 * the same table twice). Names are as stored; the picker reads the current ones from the person's tables.
 */
export function heldPlaces(capture: CaptureLike): HeldPlace[] {
  const d = (capture.decision ?? {}) as Decision;
  const offered: HeldPlace[] = d.suggestions?.length
    ? d.suggestions
    : d.agent
      ? (d.alternatives ?? []).filter((a) => d.candidateKeys?.includes(a.tableKey)).map((a) => ({ collectionId: a.collectionId, appName: a.app, label: a.table, probability: a.probability }))
      : capture.collectionId
        ? [{ collectionId: capture.collectionId, appName: "", label: "", probability: 0, entries: capture.entries ?? [] }]
        : [];
  return [...offered].sort((a, b) => b.probability - a.probability).filter((p, n, list) => list.findIndex((o) => o.collectionId === p.collectionId) === n);
}

/** "Was the amount 12.99 or 1299?": both readings of a number heard without its point (the first one, when several). */
export function amountQuestion(readings: readonly AmountReading[], fields?: readonly Pick<FieldLike, "key" | "label">[]): string {
  const r = readings[0];
  if (!r) return "What was the amount?";
  const label = fields?.find((f) => f.key === r.field)?.label?.trim().toLowerCase();
  const digits = r.digits ?? Math.max(2, (String(r.to).split(".")[1] ?? "").length);
  return `Was ${label ? `the ${label}` : "it"} ${r.to.toFixed(Math.min(digits, 20))} or ${r.from}?`;
}

/**
 * A hold on a known table, waiting on details: those fields' keys and the question. Five kinds:
 *  - the pipeline's routed entry it could not fill in (`decision.unfilled`): the fields the held row leaves empty, or
 *    every field when its values were there but could not be saved (invalid, or the table full), and `any` (one value
 *    is enough to save it);
 *  - the pipeline's routed entry with a number that reads two ways (`decision.decimalsRecovered`): those fields, and a
 *    question naming both readings (amountQuestion);
 *  - the pipeline's routed entry whose numbers looked wrong on two readings (`decision.numberCheck.held`): the
 *    table's number and money fields, and "Check the amounts."; the same for one whose numbers EXTRACT failed to read
 *    (`decision.extractFailed`, older captures), held with a rule-built reading;
 *  - the pipeline's Money in entry named like a source the app adds by itself (`decision.repeatsAlready`): no fields,
 *    and a question saying why ("Your salary is added by itself on payday. Add this one too?"); Save adds it as read;
 *  - the voice agent's (the agent's `missing`; for an unclear date, which it does not list, the table's date fields),
 *    with its question.
 * Null for every other hold. Without `fields` (a Notifications row, which does not load its table's columns) both still count,
 * with no keys.
 */
export function heldMissing(capture: CaptureLike, fields?: FieldLike[]): { keys: string[]; question: string; any?: boolean } | null {
  const d = (capture.decision ?? {}) as Decision;
  if (d.unfilled && capture.collectionId) {
    const row = capture.entries?.[0] ?? {};
    const empty = (fields ?? []).filter((f) => row[f.key] == null || row[f.key] === "");
    // The values were there but invalid (no_usable_values), or valid and the table full (table_full): every field, to
    // check them, the stored values filled in. Otherwise (nothing found, or none at all) the fields still empty.
    const checkAll = d.unfilled === "no_usable_values" || d.unfilled === "table_full" || !empty.length;
    const keys = (checkAll ? (fields ?? []) : empty).map((f) => f.key);
    return { keys, question: "What should be saved?", any: true };
  }
  if (d.repeatsAlready && capture.collectionId) return { keys: [], question: repeatsQuestion(d.repeatsAlready) };
  if (d.decimalsRecovered?.length && capture.collectionId && !d.suggestions?.length && !d.agent) {
    const keys = [...new Set(d.decimalsRecovered.map((r) => r.field))];
    return { keys, question: amountQuestion(d.decimalsRecovered, fields) };
  }
  if ((d.numberCheck?.held || d.extractFailed) && capture.collectionId && !d.suggestions?.length && !d.agent) {
    const keys = (fields ?? []).filter((f) => f.type === "currency" || f.type === "number").map((f) => f.key);
    return { keys, question: CHECK_AMOUNTS };
  }
  if (!d.agent || !capture.collectionId || (d.candidateKeys?.length ?? 0) > 1) return null;
  const unclearDate = !d.missing?.length && d.reason === "ambiguous_value";
  const keys = d.missing?.length ? d.missing : unclearDate ? (fields ?? []).filter((f) => f.type === "date" || f.type === "datetime").map((f) => f.key) : [];
  if (!keys.length && !(unclearDate && !fields)) return null;
  const first = fields?.find((f) => f.key === keys[0]);
  // The agent's own question reads as plain words ("How much was it?"); anything else gets a plain one.
  const asked = d.question?.trim();
  const question = asked && asked.endsWith("?") && asked.length <= 80 ? asked : `What was the ${(first?.label ?? (keys[0] ? humanise(keys[0]) : "date")).toLowerCase()}?`;
  return { keys, question };
}

/** The kind of hold: "missing" exactly when heldMissing finds details to ask for, else "place". */
export function heldReason(capture: CaptureLike, fields?: FieldLike[]): HeldReason {
  return { kind: heldMissing(capture, fields) ? "missing" : "place" };
}

const humanise = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
