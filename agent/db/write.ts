/**
 * The voice agent's ONLY write path to the database.
 *
 * Every function runs inside one `withTenant` transaction (RLS on, tenant from the server-signed dispatch metadata) and
 * uses drizzle's parameterised builders; nothing here splices user text into SQL.
 *
 * Idempotency: a record's id is UUIDv5(`${sessionId}:${turnId}:${collectionId}`) and the insert is
 * `on conflict do nothing`, so processing the same turn twice (a retried RPC, a double confirm) saves one row. The
 * capture row that goes with it has a derived id too and is only written when the record was actually created.
 *
 * Values are validated with the collection's record schema exactly like the capture pipeline's `lenient` step: a value
 * that breaks its field's rule is dropped and the rest is kept; a row with nothing left is not saved. A change checks
 * only the values it changes (patchedValues).
 *
 * Every write is speech's. A locked table, or an app row, is refused in words (WriteRefusedError, which
 * record-limits.ts limitErrorMessage reads) before anything is written; records_write_guard holds the same line.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { WriteRefusedError } from "@/lib/record-limits";
import { restoreRecords, trashRecords } from "@/lib/record-trash";
import { writeRecords, writeRefusal } from "@/lib/record-write";
import type { WriteOp } from "@storelah/shared/records/write-policy";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";
import { captureRowEntries, stripDevicePlaces } from "@storelah/shared/location";
import { agentConfig } from "../config";
import type { PendingRecord, TableCtx, TurnSource, WriteResult } from "../contracts";
import { localDate } from "../session/clock";
import { uuidv5 } from "./uuid";

type FieldRow = Pick<t.Field, "key" | "type" | "options" | "required">;

/** Validates, dropping values that break their field's rule (pipeline.ts `lenient`). Null when nothing usable is left. */
export function lenient(fields: FieldRow[], row: Record<string, unknown>): Record<string, unknown> | null {
  const first = validateRecord(fields, row);
  if (first.ok) return isBlankRecord(first.value) ? null : first.value;
  const bad = new Set(first.errors.map((e) => e.replace(/^\/([^ ]*).*/, "$1")).filter(Boolean));
  const trimmed = Object.fromEntries(Object.entries(row).filter(([k]) => !bad.has(k)));
  const second = validateRecord(fields, trimmed);
  return second.ok && !isBlankRecord(second.value) ? second.value : null;
}

/** Date fields marked "prefill with now" get today / now when the entry did not say when (as the pipeline does). */
function fillDefaultNow(fields: t.Field[], row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  const tz = agentConfig().timeZone;
  for (const f of fields) {
    if ((f.type === "date" || f.type === "datetime") && out[f.key] == null && f.options.defaultNow) {
      out[f.key] = f.type === "date" ? localDate(tz) : new Date().toISOString();
    }
  }
  return out;
}

/** Who every write here is, for records_write_guard: the agent writes what somebody said. */
const SPEECH = { actor: "speech" } as const;

/** Throws the reason in words when speech can't do `op` to rows with these sources in this table. */
async function refuseUnlessSpeechMay(tx: Tx, tenantId: string, collectionId: string, op: WriteOp, sources: readonly string[]): Promise<void> {
  const refused = await writeRefusal(tx, tenantId, collectionId, SPEECH.actor, op, sources);
  if (refused) throw new WriteRefusedError(refused);
}

export const recordIdFor = (sessionId: string, turnId: string, collectionId: string) => uuidv5(`${sessionId}:${turnId}:${collectionId}`);
export const clarifyCaptureIdFor = (sessionId: string, turnId: string) => uuidv5(`${sessionId}:${turnId}:clarify`);
const captureIdFor = (recordId: string) => uuidv5(`${recordId}:capture`);

export class NothingToSaveError extends Error {
  constructor() {
    super("No usable values were found in the entry.");
  }
}

/** The held capture a save answers was already saved or discarded elsewhere; nothing was written. */
export class AlreadySettledError extends Error {
  constructor() {
    super("That entry was already saved or discarded.");
  }
}

/**
 * After the guarded update of the held capture a save answers: `updated` rows it flipped, and the row's status when it
 * flipped none (null: no such row yet, as when the clarification's audit row has not landed). Only a missing row lets
 * the save go on to write its own capture; a row in any other state was settled elsewhere.
 */
export function heldSettle(updated: number, existing: string | null): "confirmed" | "settled-elsewhere" | "insert" {
  if (updated > 0) return "confirmed";
  return existing === null ? "insert" : "settled-elsewhere";
}

export type WriteRecordInput = {
  tenantId: string;
  sessionId: string;
  turnId: string;
  table: TableCtx;
  data: Record<string, unknown>;
  source: TurnSource;
  transcript: string;
  /** Router answers, probabilities, intent, model, …: stored as the capture's decision JSON (plus `agent: true`). */
  routeInfo: Record<string, unknown>;
  confidence: number;
  /** ms per stage; stored on the capture so the Notifications page can show latency. */
  timings: Record<string, number>;
  /**
   * The turn whose clarification this save answers. Its needs_confirmation capture is flipped to confirmed with the
   * record attached, instead of writing a second capture row for the same entry.
   */
  answersTurnId?: string | null;
  /** The held web capture that clarification was about (PendingRecord.captureId): that row is the one confirmed. */
  heldCaptureId?: string | null;
  /** The person set, changed or cleared a place (PendingRecord.placeSet): marked on the capture so it is never located. */
  placeSet?: boolean;
};

export type WriteRecordResult = WriteResult & { data: Record<string, unknown> };

export async function writeRecord(input: WriteRecordInput): Promise<WriteRecordResult> {
  const { table } = input;
  const data = lenient(table.fields, fillDefaultNow(table.fields, input.data));
  if (!data) throw new NothingToSaveError();
  const recordId = recordIdFor(input.sessionId, input.turnId, table.collectionId);
  const decision = {
    ...input.routeInfo,
    agent: true,
    sessionId: input.sessionId,
    turnId: input.turnId,
    target: { collectionId: table.collectionId, key: table.collectionKey, label: table.label },
    app: { id: table.app.id, name: table.app.name },
  };

  return withTenant(input.tenantId, async (tx) => {
    await refuseUnlessSpeechMay(tx, input.tenantId, table.collectionId, "insert", [input.source]);
    const inserted = await writeRecords(tx, { tenantId: input.tenantId }, { op: "insert", rows: [{ id: recordId, collectionId: table.collectionId, data, source: input.source }], skipExisting: true });
    if (inserted.length === 0) return { recordId, created: false, captureId: null, data };

    if (input.answersTurnId) {
      const clarifyId = input.heldCaptureId ?? clarifyCaptureIdFor(input.sessionId, input.answersTurnId);
      const updated = await tx
        .update(t.captures)
        .set({
          status: "confirmed",
          entries: captureRowEntries([data]),
          recordIds: [recordId],
          collectionId: table.collectionId,
          confidence: input.confidence,
          error: null,
          ...(input.placeSet ? { decision: sql`${t.captures.decision} || '{"placeSet": true}'::jsonb` } : {}),
        })
        .where(and(eq(t.captures.tenantId, input.tenantId), eq(t.captures.id, clarifyId), eq(t.captures.status, "needs_confirmation")))
        .returning({ id: t.captures.id });
      const [held] = updated.length ? [] : await tx.select({ status: t.captures.status }).from(t.captures).where(and(eq(t.captures.tenantId, input.tenantId), eq(t.captures.id, clarifyId))).limit(1);
      const settle = heldSettle(updated.length, held?.status ?? null);
      if (settle === "confirmed") return { recordId, created: true, captureId: updated[0].id, data };
      // Saved or discarded elsewhere meanwhile (the web picker, another tab): throwing rolls this record back, so the
      // entry is never saved twice.
      if (settle === "settled-elsewhere") throw new AlreadySettledError();
    }

    const [cap] = await tx
      .insert(t.captures)
      .values({
        id: captureIdFor(recordId),
        tenantId: input.tenantId,
        kind: input.source,
        transcript: input.transcript,
        decision,
        extraction: { data: stripDevicePlaces(input.data) },
        entries: captureRowEntries([data]),
        confidence: input.confidence,
        status: "saved",
        collectionId: table.collectionId,
        recordIds: [recordId],
        timings: input.timings,
      })
      .onConflictDoNothing({ target: t.captures.id })
      .returning({ id: t.captures.id });
    return { recordId, created: true, captureId: cap?.id ?? null, data };
  }, SPEECH);
}

/** The audit row for a turn the agent asked about. Shows on the Notifications page as "needs confirming". Idempotent per turn. */
export async function recordClarification(input: {
  tenantId: string;
  sessionId: string;
  source: TurnSource;
  pending: PendingRecord;
  table: TableCtx | null;
  routeInfo: Record<string, unknown>;
  confidence: number;
  timings: Record<string, number>;
}): Promise<string | null> {
  const id = clarifyCaptureIdFor(input.sessionId, input.pending.turnId);
  const rows = await withTenant(input.tenantId, (tx) =>
    tx
      .insert(t.captures)
      .values({
        id,
        tenantId: input.tenantId,
        kind: input.source,
        transcript: input.pending.transcript,
        decision: { ...input.routeInfo, agent: true, sessionId: input.sessionId, turnId: input.pending.turnId, question: input.pending.question, missing: input.pending.missing, candidateKeys: input.pending.candidateKeys },
        extraction: { data: stripDevicePlaces(input.pending.data) },
        entries: captureRowEntries([input.pending.data]),
        confidence: input.confidence,
        status: "needs_confirmation",
        collectionId: input.table?.collectionId ?? null,
        timings: input.timings,
      })
      .onConflictDoNothing({ target: t.captures.id })
      .returning({ id: t.captures.id }),
  );
  return rows[0]?.id ?? null;
}

/** Marks a held clarification as dropped (the user moved on or said never mind). */
export async function discardClarification(tenantId: string, sessionId: string, turnId: string): Promise<void> {
  const id = clarifyCaptureIdFor(sessionId, turnId);
  await withTenant(tenantId, (tx) => tx.update(t.captures).set({ status: "discarded" }).where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, id), eq(t.captures.status, "needs_confirmation"))));
}

async function recordRow(tenantId: string, recordId: string) {
  const [row] = await withTenant(tenantId, (tx) => tx.select().from(t.records).where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, recordId))).limit(1));
  return row ?? null;
}

export type UndoResult = { recordId: string; collectionId: string; batchId: string; data: Record<string, unknown> };

/**
 * Moves the record to the trash (src/lib/record-trash.ts), the same Undo the "My data" page uses, so it can be put back
 * for a day with `redoRecord(batchId)`. Null when the record is already gone.
 */
export async function undoRecord(tenantId: string, recordId: string): Promise<UndoResult | null> {
  const row = await recordRow(tenantId, recordId);
  if (!row) return null;
  const res = await trashRecords(tenantId, row.collectionId, [recordId], SPEECH.actor);
  if (!res || "error" in res) return null;
  // The capture that saved it would still read "saved" on the Notifications page; it is discarded now, and saved again on redo.
  await setCaptureStatus(tenantId, recordId, "discarded");
  return { recordId, collectionId: row.collectionId, batchId: res.batchId, data: row.data };
}

/** Puts an undone record back (same id, number and timestamps). */
export async function redoRecord(tenantId: string, batchId: string, recordId?: string): Promise<boolean> {
  const n = await restoreRecords(tenantId, batchId, SPEECH.actor);
  const restored = typeof n === "number" && n > 0;
  if (restored && recordId) await setCaptureStatus(tenantId, recordId, "saved");
  return restored;
}

/** Status of the agent capture that saved `recordId` (its record_ids contain it). */
async function setCaptureStatus(tenantId: string, recordId: string, status: t.CaptureStatus) {
  await withTenant(tenantId, (tx) => tx.update(t.captures).set({ status }).where(and(eq(t.captures.tenantId, tenantId), sql`${t.captures.recordIds} @> array[${recordId}]::uuid[]`)));
}

export type UpdateResult = { recordId: string; collectionId: string; data: Record<string, unknown>; dropped: string[] };

/**
 * An entry's values after a spoken change: only the values `patch` gives for the table's fields are checked (leniently:
 * one its field won't take is dropped), and every other field keeps its stored value as it is. So renaming an entry
 * can't erase a value speech couldn't have stored, a −200. A column taken away is left behind. `dropped` is the keys
 * given that came to nothing. Null when the entry would be left with nothing.
 */
export function patchedValues(fields: FieldRow[], stored: Record<string, unknown>, patch: Record<string, unknown>): { data: Record<string, unknown>; dropped: string[] } | null {
  const known = new Set(fields.map((f) => f.key));
  const given = Object.fromEntries(Object.entries(patch).filter(([k]) => known.has(k)));
  const changed = fields.filter((f) => f.key in given);
  const first = validateRecord(changed, given);
  let checked: Record<string, unknown> = first.ok ? first.value : {};
  if (!first.ok) {
    const bad = new Set(first.errors.map((e) => e.replace(/^\/([^ ]*).*/, "$1")).filter(Boolean));
    const second = validateRecord(changed.filter((f) => !bad.has(f.key)), given);
    checked = second.ok ? second.value : {};
  }
  const data = Object.fromEntries(fields.map((f) => [f.key, f.key in checked ? checked[f.key] : (stored[f.key] ?? null)]));
  if (isBlankRecord(data)) return null;
  return { data, dropped: Object.keys(patch).filter((k) => !known.has(k) || data[k] == null || !(k in checked)) };
}

/** Changes some of the record's values (patchedValues), against the collection's current fields. */
export async function updateRecord(tenantId: string, recordId: string, patch: Record<string, unknown>): Promise<UpdateResult | null> {
  return withTenant(tenantId, async (tx) => {
    const [row] = await tx.select().from(t.records).where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, recordId))).limit(1);
    if (!row) return null;
    await refuseUnlessSpeechMay(tx, tenantId, row.collectionId, "edit", [row.source]);
    const fields = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, row.collectionId)));
    const next = patchedValues(fields, row.data, patch);
    if (!next) return null;
    await writeRecords(tx, { tenantId }, { op: "patch", id: recordId, data: next.data });
    return { recordId, collectionId: row.collectionId, ...next };
  }, SPEECH);
}

const NUMERIC = new Set<t.FieldType>(["number", "currency"]);
const DATED = new Set<t.FieldType>(["date", "datetime"]);
const compatible = (a: t.FieldType, b: t.FieldType) => a === b || (NUMERIC.has(a) && NUMERIC.has(b)) || (DATED.has(a) && DATED.has(b));

/**
 * Re-maps values from one table's fields onto another's: same key and compatible type first, then the first unused
 * source field of a compatible type (an amount stays an amount, a date a date). Select values survive only when the
 * target offers that choice. Everything else is reported as dropped.
 */
export function remapData(from: t.Field[], to: t.Field[], data: Record<string, unknown>): { data: Record<string, unknown>; dropped: string[] } {
  const out: Record<string, unknown> = {};
  const used = new Set<string>();
  const fits = (src: t.Field, dst: t.Field) => {
    const v = data[src.key];
    if (v == null || v === "" || !compatible(src.type, dst.type)) return false;
    if (dst.type === "select") return (dst.options.choices ?? []).some((c) => c.value === v);
    return true;
  };
  for (const dst of to) {
    const src = from.find((f) => f.key === dst.key);
    if (src && fits(src, dst)) {
      out[dst.key] = data[src.key];
      used.add(src.key);
    }
  }
  for (const dst of to) {
    if (dst.key in out) continue;
    const src = from.find((f) => !used.has(f.key) && f.type !== "select" && fits(f, dst));
    if (src) {
      out[dst.key] = data[src.key];
      used.add(src.key);
    }
  }
  const dropped = from.filter((f) => !used.has(f.key) && data[f.key] != null && data[f.key] !== "").map((f) => f.key);
  return { data: out, dropped };
}

export type MoveResult = { recordId: string; fromCollectionId: string; data: Record<string, unknown>; dropped: string[] };

/**
 * Moves a record to another table, keeping its id (so the web page's row and later corrections still find it).
 * Delete + insert in one transaction: the new collection numbers it (records_assign_seq) and recomputes occurred_at.
 * Both tables must be open to speech, and the row one somebody added.
 */
export async function moveRecord(tenantId: string, recordId: string, toCollectionId: string, table: TableCtx): Promise<MoveResult | null> {
  return withTenant(tenantId, async (tx) => {
    const [row] = await tx.select().from(t.records).where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, recordId))).limit(1);
    if (!row) return null;
    if (row.collectionId === toCollectionId) return { recordId, fromCollectionId: row.collectionId, data: row.data, dropped: [] };
    await refuseUnlessSpeechMay(tx, tenantId, row.collectionId, "moveTable", [row.source]);
    await refuseUnlessSpeechMay(tx, tenantId, toCollectionId, "moveTable", [row.source]);
    const fromFields = await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, row.collectionId)));
    const mapped = remapData(fromFields, table.fields, row.data);
    const data = lenient(table.fields, fillDefaultNow(table.fields, mapped.data));
    if (!data) return null;
    await writeRecords(tx, { tenantId }, { op: "moveTable", row, toCollectionId, data });
    // Keep the Notifications page truthful: the capture that saved it now points at the new table, and its copy of this
    // row (only this one: a capture can hold several) reads as moved. Never a device place on the capture row.
    const caps = await tx
      .select({ id: t.captures.id, entries: t.captures.entries, recordIds: t.captures.recordIds })
      .from(t.captures)
      .where(and(eq(t.captures.tenantId, tenantId), sql`${recordId}::uuid = any(${t.captures.recordIds})`, inArray(t.captures.status, ["saved", "confirmed"])));
    for (const c of caps) {
      const at = c.recordIds.indexOf(recordId);
      const entries = c.recordIds.length <= 1 ? [data] : (c.entries ?? []).map((e, i) => (i === at ? data : e));
      await tx
        .update(t.captures)
        .set({ collectionId: toCollectionId, entries: captureRowEntries(entries) })
        .where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, c.id)));
    }
    return { recordId, fromCollectionId: row.collectionId, data, dropped: mapped.dropped };
  }, SPEECH);
}
