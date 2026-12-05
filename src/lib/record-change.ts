/**
 * Changing some of an entry's values in place (PATCH /api/records/[id]): the phone's Home marks a to-do done with it,
 * and a template's widgets tick a to-do off (its done flag and when), or any other partial edit. It also moves an entry
 * to another open table of its app, as a to-do moves from Work to Personal, in the same write.
 */
import { movedRow } from "@storelah/shared/records/move";
import type { WriteActor } from "@storelah/shared/records/write-policy";
import { tableDataOf } from "@storelah/shared/templates/data-view";
import { and, eq } from "drizzle-orm";
import { type Tx, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { serverToday } from "@/lib/money/clock";
import { editChanges, logsEdit } from "@/lib/record-edits";
import { noteClaudeChange } from "@/lib/money/store";
import { limitErrorMessage } from "@/lib/record-limits";
import { signedKey, tableSignedKey, writeRecords, writeRefusal } from "@/lib/record-write";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";

export type RecordChange = { ok: true; id: string } | { ok: false; errors: string[] };
/** changeRecordIn's answer: `policy` says the write policy refused it (a locked table, an app's own row), not the values. */
export type RecordChangeIn = RecordChange | { ok: false; errors: string[]; policy: true };

/** Why a move to a table that isn't another of the entry's own app's is refused. */
export const OTHER_APP_TABLE = "An entry moves only to another table of its app.";

/** The table `to` with its app's config, when it's another table of the app that holds `from`; else null. */
async function moveTarget(tx: Tx, tenantId: string, from: string, to: string): Promise<{ id: string; key: string; config: unknown } | null> {
  const [source] = await tx.select({ appId: t.collections.appId }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, from))).limit(1);
  const [target] = await tx
    .select({ id: t.collections.id, key: t.collections.key, appId: t.collections.appId, config: t.apps.config })
    .from(t.collections)
    .innerJoin(t.apps, eq(t.apps.id, t.collections.appId))
    .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, to)))
    .limit(1);
  return source && target && target.appId === source.appId ? target : null;
}

/** The table's signed column when `after` keeps its stored value: a negative already there stays valid. */
async function keptSigned(tx: Tx, tenantId: string, collectionId: string, before: Record<string, unknown>, after: Record<string, unknown>): Promise<string | null> {
  const key = await tableSignedKey(tx, tenantId, collectionId);
  return key && JSON.stringify(before[key] ?? null) === JSON.stringify(after[key] ?? null) ? key : null;
}

/**
 * Merges `patch` over the entry's stored values and keeps the rest. Only the keys of the entry's own table count; the
 * merged entry is checked again against that table's fields, by the same validator as a new entry, and a null or a blank
 * ("", as POST's givenValues drops it) clears a value (left out, as a value that was never given is). The date trigger recomputes `occurred_at`. Scoped to the
 * tenant: null when the entry is not one of theirs. With `editor` (a person's change, PATCH /api/records/[id]; never an
 * AI client's), a change to an entry a capture saved within the last day is logged to record_edits in the same
 * transaction: the admin users page counts those as the capture's misses (src/lib/admin/misses.ts). `editor.intent`
 * "tick" (a card or row's done or status quick-set) logs it as a tick, never a miss, whatever fields it set; any other
 * change, a done switch flipped in the record sheet too, is a correction. `actor` is who is changing it: a locked table or
 * an app row refuses in words, and so does the guard if it gets that far. Claude's change on a money app posts its
 * notice in the same transaction.
 *
 * `to` moves it to that table, which must be another of its app's, and both tables must let `actor` move a row
 * ("moveTable"). The entry becomes what the voice agent's move makes of it too (movedRow): its values remapped onto the
 * new table's fields, the patch, in those fields, over them, and the new table's add-form defaults for what's still
 * empty. It keeps its id and when it was added.
 */
export async function changeRecord(
  tenantId: string,
  id: string,
  patch: Readonly<Record<string, unknown>>,
  actor: WriteActor,
  editor?: { userId: string; intent?: "tick" },
  to?: string,
): Promise<RecordChange | null> {
  // The answer as the API sends it: which kind of refusal it was stays with the capture pipeline (changeRecordIn).
  const change = withTenant(tenantId, async (tx): Promise<RecordChange | null> => {
    const r = await changeRecordIn(tx, tenantId, id, patch, actor, editor, to);
    return r && !r.ok ? { ok: false, errors: r.errors } : r;
  }, { actor });
  return change.catch((e): RecordChange => {
    const refused = limitErrorMessage(e);
    if (refused) return { ok: false, errors: [refused] };
    throw e;
  });
}

/**
 * changeRecord in a transaction the caller holds (as `actor`, for records_write_guard): the capture pipeline writes a
 * spoken change and the capture's final row in one (pipeline.ts changeEntry), so neither commits without the other. A
 * limit or guard refusal throws here, as the caller's transaction is rolled back with it.
 */
export async function changeRecordIn(
  tx: Tx,
  tenantId: string,
  id: string,
  patch: Readonly<Record<string, unknown>>,
  actor: WriteActor,
  editor?: { userId: string; intent?: "tick" },
  to?: string,
): Promise<RecordChangeIn | null> {
  // Locked until the change is written: two changes at once (a tick and its Undo) never lose one another's values.
  const [row] = await tx.select().from(t.records).where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, id))).limit(1).for("update");
  if (!row) return null;
  const target = to && to !== row.collectionId ? await moveTarget(tx, tenantId, row.collectionId, to) : null;
  if (to && to !== row.collectionId && !target) return { ok: false, errors: [OTHER_APP_TABLE] };
  for (const collectionId of target ? [row.collectionId, target.id] : [row.collectionId]) {
    const refused = await writeRefusal(tx, tenantId, collectionId, actor, target ? "moveTable" : "edit", [row.source]);
    if (refused) return { ok: false, errors: [refused], policy: true };
  }
  const collectionId = target?.id ?? row.collectionId;
  const fieldsOf = (id: string) => tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), eq(t.fields.collectionId, id)));
  const fieldRows = await fieldsOf(collectionId);
  const known = new Set(fieldRows.map((f) => f.key));
  const given = Object.entries(patch).filter(([k]) => known.has(k));
  if (given.length === 0 && !target) return { ok: false, errors: ["Change at least one field."] };
  let values: Record<string, unknown>;
  if (target) {
    const to = { fields: fieldRows, data: tableDataOf(target.config)[target.key] };
    values = movedRow(await fieldsOf(row.collectionId), to, row.data as Record<string, unknown>, serverToday(), Object.fromEntries(given)).data;
  } else {
    values = { ...(row.data as Record<string, unknown>), ...Object.fromEntries(given) };
    for (const [k, v] of given) if (v == null || v === "") delete values[k];
  }
  if (isBlankRecord(values)) return { ok: false, errors: ["Fill in at least one field."] };
  // A person or Claude may give the table's signed amount a negative, so editing another value keeps a stored one.
  // Speech never stores a new negative, but a change to another value keeps the one stored (records_write_guard's
  // rule): only a signed value the patch leaves as it was may stay negative. Round 93: a value left as it was stored
  // isn't held to a pattern its field took later (a to-do's "06:86" from an older build), so the rest of it still saves.
  const stored = row.data as Record<string, unknown>;
  const kept = Object.keys(values).filter((k) => JSON.stringify(values[k]) === JSON.stringify(stored[k]));
  const v = validateRecord(fieldRows, values, { signed: await signedKey(tx, tenantId, collectionId, actor) ?? (target ? null : await keptSigned(tx, tenantId, collectionId, stored, values)), kept });
  if (!v.ok) return { ok: false, errors: v.errors };
  const wrote = target
    ? await writeRecords(tx, { tenantId }, { op: "moveTable", row, toCollectionId: target.id, data: v.value })
    : await writeRecords(tx, { tenantId }, { op: "patch", id, data: v.value });
  // Only a patch that changed the row says Claude changed it: the same values again write nothing.
  if (actor === "claude" && wrote !== 0) await noteClaudeChange(tx, tenantId, collectionId);
  if (editor && logsEdit(row.source, row.createdAt)) {
    const changes = editChanges(fieldRows, given.map(([k]) => k), row.data as Record<string, unknown>, v.value);
    if (changes.length > 0) {
      await tx.insert(t.recordEdits).values({
        tenantId,
        userId: editor.userId,
        collectionId: row.collectionId,
        recordId: id,
        source: row.source,
        recordCreatedAt: row.createdAt,
        changes,
        tick: editor.intent === "tick",
      });
    }
  }
  return { ok: true, id };
}
