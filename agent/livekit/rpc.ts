/**
 * RPC methods the /voice page calls on the agent participant: confirm a held entry, undo, move to another table, and
 * type an entry instead of saying it.
 *
 * Trust: only the dispatching user's participant may call (identity check against the identities allowed for this job);
 * the tenant comes from the server-signed dispatch metadata, never from a payload. Payloads are size-checked and
 * zod-validated before anything runs; responses are tiny `RpcResponse` JSON. State changes go through
 * `SessionState.exclusive`, so a tap and a spoken turn never interleave.
 */
import { RpcError, type Room, type RpcInvocationData } from "@livekit/rtc-node";
import { z } from "zod";
import { RPC, type IngestEvent, type RpcResponse, type TableCtx } from "../contracts";
import { moveRecord, undoRecord, writeRecord } from "../db/write";
import { UUID_RE } from "../db/uuid";
import { buildRecord } from "../extract/record";
import type { IngestAgent } from "../session/ingest-agent";
import { say } from "../session/process";
import type { SessionState } from "../session/state";
import { ingestEvent, publishIngestEvent } from "./events";

/** LiveKit's RPC payload limit (15 KiB) for requests and responses. */
export const RPC_MAX_BYTES = 15 * 1024;
const MAX_TEXT_CHARS = 1000;
const HANDLER_TIMEOUT_MS = 8000;

const Confirm = z.object({ turn_id: z.string().min(1).max(64) });
const Undo = z.object({ record_id: z.string().regex(UUID_RE) });
const Reassign = z.object({ record_id: z.string().regex(UUID_RE), table: z.string().min(1).max(200) });
const SubmitText = z.object({ text: z.string().trim().min(1).max(MAX_TEXT_CHARS) });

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

type Handler<T> = (args: T, inv: RpcInvocationData) => Promise<RpcResponse>;

function method<T>(state: SessionState, allowed: () => Set<string>, schema: z.ZodType<T>, handler: Handler<T>) {
  return async (inv: RpcInvocationData): Promise<string> => {
    if (!allowed().has(inv.callerIdentity)) {
      console.warn(`[agent] rpc ${inv.method} refused from ${inv.callerIdentity}`);
      throw new RpcError(403, "Not allowed.");
    }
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
      console.warn(`[agent] rpc ${inv.method} failed: ${(e as Error).message}`);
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
        // chosen table): build it now for the table confirmed, from that turn's parsed values and Jev answers.
        let data = p.data;
        const call = state.calls.get(p.turnId);
        if (p.tableKey !== table.key && call) {
          const turn = state.turnState(p.turnId, p.transcript, "voice");
          const built = buildRecord(table, p.transcript, call.parsed, call.answers, state.cfg.thresholds, { today: turn.today, now: turn.now });
          data = { ...built.data, ...Object.fromEntries(Object.entries(p.data).filter(([k, v]) => v != null && k in built.data)) };
        }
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
        });
        state.pending = null;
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
        const res = await moveRecord(state.tenantId, record_id, table.collectionId, table);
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
    RPC.submitText,
    method(state, allowed, SubmitText, async ({ text }) => {
      // Not wrapped in exclusive here: submitText queues its processTurn itself, and the LLM reply must not hold the lock.
      await agent.submitText(text);
      return ok();
    }),
  );
}

