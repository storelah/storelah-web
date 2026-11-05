/**
 * RPC methods the /voice page calls on the agent participant: confirm a held entry, undo, move to another table, and
 * type an entry instead of saying it. The record button's drawer for a held capture also revises the waiting entry
 * (another table, edited values) before it is confirmed.
 *
 * Trust: only the dispatching user's participant may call (identity check against the identities allowed for this job);
 * the tenant comes from the server-signed dispatch metadata, never from a payload. Payloads are size-checked and
 * zod-validated before anything runs; responses are tiny `RpcResponse` JSON. State changes go through
 * `SessionState.exclusive`, so a tap and a spoken turn never interleave.
 */
import { RpcError, type Room, type RpcInvocationData } from "@livekit/rtc-node";
import { z } from "zod";
import { LOCATION_LABEL_MAX } from "@storelah/shared/location";
import { RPC, type IngestEvent, type PendingRecord, type RpcResponse, type TableCtx } from "../contracts";
import { WriteRefusedError } from "@/lib/record-limits";
import { AlreadySettledError, moveRecord, undoRecord, writeRecord } from "../db/write";
import { UUID_RE } from "../db/uuid";
import { parseValues } from "../extract/parse";
import { buildRecord } from "../extract/record";
import { askTable } from "../router/templates";
import type { IngestAgent } from "../session/ingest-agent";
import { say } from "../session/process";
import type { SessionState } from "../session/state";
import { ingestEvent, publishIngestEvent } from "./events";
import { failureLog } from "@/lib/ingest/capture-log";

/** LiveKit's RPC payload limit (15 KiB) for requests and responses. */
export const RPC_MAX_BYTES = 15 * 1024;
const MAX_TEXT_CHARS = 1000;
const HANDLER_TIMEOUT_MS = 8000;

const Confirm = z.object({ turn_id: z.string().min(1).max(64) });
const Undo = z.object({ record_id: z.string().regex(UUID_RE) });
const Reassign = z.object({ record_id: z.string().regex(UUID_RE), table: z.string().min(1).max(200) });
const SubmitText = z.object({ text: z.string().trim().min(1).max(MAX_TEXT_CHARS) });
/**
 * A place set with "Use current location" in the held drawer (the `location` field type, @storelah/shared/location):
 * the same shape and bounds as the record schema and DevicePositionBody. The capture row never keeps its coordinates
 * (writeRecord stores rows through captureRowEntries); the record does.
 */
const Place = z
  .object({
    label: z.string().trim().min(1).max(LOCATION_LABEL_MAX),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    accuracy: z.number().min(0).optional(),
    said: z.boolean().optional(),
  })
  .strict();
const Revise = z.object({
  turn_id: z.string().min(1).max(64),
  collection_id: z.string().regex(UUID_RE).optional(),
  data: z.record(z.string(), z.union([z.string().max(MAX_TEXT_CHARS), z.number(), z.boolean(), z.null(), Place])).optional(),
});

const ok = (event?: IngestEvent): RpcResponse => (event ? { ok: true, event } : { ok: true });
const fail = (error: string): RpcResponse => ({ ok: false, error });

function respond(res: RpcResponse): string {
  const json = JSON.stringify(res);
  if (Buffer.byteLength(json) <= RPC_MAX_BYTES) return json;
  // An event with a long text field could pass the limit; the page also receives it on ingest.events.
  return JSON.stringify(res.ok ? { ok: true } : { ok: false, error: res.error.slice(0, 500) });
}

/** The table the page named: the TableCtx key first (what events carry), then the collection key or label. */
function findTable(tables: TableCtx[], name: string): TableCtx | null {
  const n = name.trim().toLowerCase();
  return tables.find((t) => t.key === name) ?? tables.find((t) => t.collectionKey.toLowerCase() === n || t.label.toLowerCase() === n) ?? null;
}

/** A table by collection id, reloading the schema once when it is not known yet (created mid-session). */
async function tableById(state: SessionState, collectionId: string): Promise<TableCtx | null> {
  const find = (tables: TableCtx[]) => tables.find((t) => t.collectionId === collectionId) ?? null;
  return find(state.schema.current().tables) ?? find((await state.schema.refresh()).tables);
}

/**
 * The waiting entry's values for `table`: its own when that is its table, else what the web pipeline built for it
 * (a held capture's `seeded`), else built now from the turn's parsed values and Jev answers.
 */
function entryFor(state: SessionState, p: PendingRecord, table: TableCtx): Record<string, unknown> {
  if (p.tableKey === table.key) return p.data;
  const seeded = p.seeded?.[table.key];
  if (seeded) return seeded;
  const turn = state.turnState(p.turnId, p.transcript, "voice");
  const clock = { today: turn.today, now: turn.now };
  const call = state.calls.get(p.turnId);
  const built = buildRecord(table, p.transcript, call?.parsed ?? parseValues(p.transcript, { ...clock, timeZone: "" }), call?.answers ?? null, state.cfg.thresholds, clock);
  return { ...built.data, ...Object.fromEntries(Object.entries(p.data).filter(([k, v]) => v != null && k in built.data)) };
}

type Handler<T> = (args: T, inv: RpcInvocationData) => Promise<RpcResponse>;

function method<T>(state: SessionState, allowed: () => Set<string>, schema: z.ZodType<T>, handler: Handler<T>) {
  return async (inv: RpcInvocationData): Promise<string> => {
    if (!allowed().has(inv.callerIdentity)) {
      console.warn(`[agent] rpc ${inv.method} refused from ${inv.callerIdentity}`);
      throw new RpcError(403, "Not allowed.");
    }
    state.onActivity();
    if (Buffer.byteLength(inv.payload) > RPC_MAX_BYTES) return respond(fail("Payload too large."));
    let raw: unknown;
    try {
      raw = JSON.parse(inv.payload);
    } catch {
      return respond(fail("Payload is not JSON."));
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return respond(fail(`Invalid payload: ${parsed.error.issues.map((i) => `${i.path.join(".") || "payload"} ${i.message}`).join("; ")}`));
    const deadline = Math.min(HANDLER_TIMEOUT_MS, Math.max(1000, inv.responseTimeout - 500));
    let timer: NodeJS.Timeout | undefined;
    try {
      const res = await Promise.race([
        handler(parsed.data, inv),
        new Promise<RpcResponse>((resolve) => {
          timer = setTimeout(() => resolve(fail("Timed out.")), deadline);
        }),
      ]);
      return respond(res);
    } catch (e) {
      // The error's name and code only: a database error's message carries the query's values (a place's coordinates).
      console.warn(`[agent] rpc ${inv.method} failed: ${failureLog(e)}`);
      return respond(fail("Something went wrong."));
    } finally {
      clearTimeout(timer);
    }
  };
}

export function registerIngestRpc(room: Room, state: SessionState, agent: IngestAgent, allowed: () => Set<string>): void {
  const lp = room.localParticipant;
  if (!lp) throw new Error("registerIngestRpc: room is not connected");

  lp.registerRpcMethod(
    RPC.confirm,
    method(state, allowed, Confirm, ({ turn_id }) =>
      state.exclusive(async () => {
        const p = state.pending;
        if (!p || p.turnId !== turn_id) return fail("Nothing is waiting for confirmation on that turn.");
        let tables = state.schema.current().tables;
        const key = p.tableKey ?? p.candidateKeys[0];
        if (!key) return fail("No table to save it to.");
        let table = tables.find((t) => t.key === key) ?? null;
        if (!table) {
          tables = (await state.schema.refresh()).tables;
          table = tables.find((t) => t.key === key) ?? null;
        }
        if (!table) return fail("That table no longer exists.");
        // A held entry whose table was the open question has no values yet (the router only builds a record for a
        // chosen table): build it now for the table confirmed.
        const data = entryFor(state, p, table);
        const res = await writeRecord({
          tenantId: state.tenantId,
          sessionId: state.sessionId,
          turnId: p.turnId,
          table,
          data,
          source: "voice",
          transcript: p.transcript,
          routeInfo: { route: "confirm", via: "rpc", candidateKeys: p.candidateKeys, missing: p.missing },
          confidence: 1,
          timings: {},
          answersTurnId: p.turnId,
          heldCaptureId: p.captureId ?? null,
          placeSet: !!p.placeSetIn?.includes(table.collectionId),
        }).catch((e: Error) => {
          if (e instanceof AlreadySettledError) return null;
          if (e instanceof WriteRefusedError) return e;
          throw e;
        });
        // A locked table (agent/db/write.ts): said in words, and the entry stays held to save somewhere open.
        if (res instanceof WriteRefusedError) return fail(res.message);
        state.pending = null;
        // Saved or discarded on the web meanwhile: nothing was written, and nothing is waiting any more.
        if (!res) return fail("That entry was already saved or discarded.");
        state.last = { recordId: res.recordId, tableKey: table.key, data: res.data, turnId: p.turnId };
        state.rememberRecord(res.recordId, p.turnId);
        const said = say.saved(table, res.data);
        const event = ingestEvent({ status: "confirmed", turnId: p.turnId, recordId: res.recordId, table, fields: res.data, confidence: 1, said });
        publishIngestEvent(room, event);
        state.pushHistory("agent", said);
        agent.speak(said);
        return ok(event);
      }),
    ),
  );

  lp.registerRpcMethod(
    RPC.undo,
    method(state, allowed, Undo, ({ record_id }) =>
      state.exclusive(async () => {
        const res = await undoRecord(state.tenantId, record_id);
        if (!res) return fail("That entry is already gone.");
        const turnId = state.recordTurns.get(record_id) ?? (state.last?.recordId === record_id ? state.last.turnId : "rpc");
        if (state.last?.recordId === record_id) state.last = null;
        state.lastUndo = { recordId: record_id, batchId: res.batchId, turnId };
        const table = state.schema.current().tables.find((t) => t.collectionId === res.collectionId) ?? null;
        const said = say.undone();
        const event = ingestEvent({ status: "undone", turnId, recordId: record_id, table, fields: res.data, said });
        publishIngestEvent(room, event);
        state.pushHistory("agent", said);
        agent.speak(said);
        return ok(event);
      }),
    ),
  );

  lp.registerRpcMethod(
    RPC.reassignTable,
    method(state, allowed, Reassign, ({ record_id, table: name }) =>
      state.exclusive(async () => {
        let table = findTable(state.schema.current().tables, name);
        if (!table) table = findTable((await state.schema.refresh()).tables, name);
        if (!table) return fail(`No table "${name}".`);
        const res = await moveRecord(state.tenantId, record_id, table.collectionId, table).catch((e: Error) => {
          if (e instanceof WriteRefusedError) return e;
          throw e;
        });
        if (res instanceof WriteRefusedError) return fail(res.message);
        if (!res) return fail("That entry could not be moved.");
        const turnId = state.recordTurns.get(record_id) ?? (state.last?.recordId === record_id ? state.last.turnId : "rpc");
        if (state.last?.recordId === record_id) state.last = { ...state.last, tableKey: table.key, data: res.data };
        const said = say.moved(table);
        const event = ingestEvent({ status: "moved", turnId, recordId: record_id, table, fields: res.data, said });
        publishIngestEvent(room, event);
        state.pushHistory("agent", said);
        agent.speak(said);
        return ok(event);
      }),
    ),
  );

  lp.registerRpcMethod(
    RPC.revise,
    method(state, allowed, Revise, ({ turn_id, collection_id, data }) =>
      state.exclusive(async () => {
        const p = state.pending;
        if (!p || p.turnId !== turn_id) return fail("Nothing is waiting on that entry.");
        const tables = state.schema.current().tables;
        const id = collection_id ?? tables.find((t) => t.key === (p.tableKey ?? p.candidateKeys[0]))?.collectionId;
        const table = id ? await tableById(state, id) : null;
        if (!table) return fail("That table no longer exists.");
        const values = { ...entryFor(state, p, table), ...(data ?? {}) };
        // A table picked by hand is settled: the open question becomes a yes/no about it, asked silently (the page shows
        // it), so a spoken "yes" or a tap on Save files it.
        const question = p.tableKey === table.key ? p.question : askTable([table]);
        // A place set, changed or cleared here is the person's: never filled in from the device after the save.
        // Kept per table and never removed: picking another table and coming back still finds it.
        const touched = Object.keys(data ?? {}).some((k) => table.fields.some((f) => f.key === k && f.type === "location"));
        const placeSetIn = touched && !p.placeSetIn?.includes(table.collectionId) ? [...(p.placeSetIn ?? []), table.collectionId] : p.placeSetIn;
        state.pending = {
          ...p,
          placeSetIn,
          tableKey: table.key,
          candidateKeys: [table.key],
          data: values,
          missing: table.requiredFieldKeys.filter((k) => values[k] == null || values[k] === ""),
          question,
        };
        const event = ingestEvent({ status: "needs_clarification", turnId: p.turnId, table, fields: values, said: null });
        publishIngestEvent(room, event);
        return ok(event);
      }),
    ),
  );

  lp.registerRpcMethod(
    RPC.submitText,
    method(state, allowed, SubmitText, async ({ text }) => {
      // Not wrapped in exclusive here: submitText queues its processTurn itself, and the LLM reply must not hold the lock.
      await agent.submitText(text);
      return ok();
    }),
  );
}

