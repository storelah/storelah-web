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
 * "missing" (answer the agent's question, or fill in a routed entry's details). `short` is the Logs row's words.
 */
import type { Capture, Field } from "@/lib/db/schema";

/** Why a routed entry was held for its details (`decision.unfilled`, written by the pipeline and the job's give-up). */
export type Unfilled = "nothing_found" | "no_usable_values" | "extract_failed" | "table_full";
/** How a routed entry's hold reason starts (captures.error); the rest says what went wrong. */
export const UNFILLED_PREFIX = "Couldn't fill in the details.";

type Decision = {
  agent?: boolean;
  unfilled?: Unfilled;
  reason?: string;
  suggestions?: { collectionId: string; appName: string; label: string; probability: number; entries?: Record<string, unknown>[] }[];
  alternatives?: { collectionId: string; tableKey: string; table: string; app: string; probability: number }[];
  candidateKeys?: string[];
  missing?: string[];
  question?: string;
};

export type HeldReason = { kind: "place" | "missing"; short: string };

/** A place a held capture offers, best first. `entries`: the entry as it would be saved there, when it was built. */
export type HeldPlace = { collectionId: string; appName: string; label: string; probability: number; entries?: Record<string, unknown>[] };

/** A table a held capture can be saved into, with its app's name and home-screen icon (GET /api/captures/:id `places`). */
export type HeldPlaceOption = { collectionId: string; label: string; appId: string; appName: string; appSlug: string; appIcon: string | null; appIconColor: string | null };

/** "Money › Expenses", or just "Expenses" when the table is named like its app. */
export const placeName = (app: string, table: string) => (!app || app === table ? table : `${app} › ${table}`);

/**
 * The places a held capture offers, most likely first: the pipeline's suggestions, or the tables the voice agent asked
 * between; an older capture (no suggestions) offers the table it was held under. One per table (the pipeline can offer
 * the same table twice). Names are as stored; the picker reads the current ones from the person's tables.
 */
export function heldPlaces(capture: Pick<Capture, "decision" | "collectionId" | "entries">): HeldPlace[] {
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

/**
 * A hold on a known table, waiting on details: those fields' keys and the question. Two kinds:
 *  - the pipeline's routed entry it could not fill in (`decision.unfilled`): the fields the held row leaves empty, or
 *    every field when its values were there but could not be saved (invalid, or the table full), and `any` (one value
 *    is enough to save it);
 *  - the voice agent's (the agent's `missing`; for an unclear date, which it does not list, the table's date fields),
 *    with its question.
 * Null for every other hold. Without `fields` (a Logs row, which does not load its table's columns) both still count,
 * with no keys.
 */
export function heldMissing(capture: Pick<Capture, "decision" | "collectionId"> & Partial<Pick<Capture, "entries">>, fields?: Field[]): { keys: string[]; question: string; any?: boolean } | null {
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

/** The kind of hold and its words: "missing" exactly when heldMissing finds details to ask for, else "place". */
export function heldReason(capture: Pick<Capture, "decision" | "collectionId">, fields?: Field[]): HeldReason {
  return heldMissing(capture, fields) ? { kind: "missing", short: "Missing details" } : { kind: "place", short: "Pick an app" };
}

const humanise = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
