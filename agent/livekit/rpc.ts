/**
 * RPC methods the /voice page calls on the agent participant: confirm a held entry, undo, move to another table, and
 * type an entry instead of saying it. The capture dock calls submit_text with a `capture_id` to hand a web capture
 * over for a spoken reply (agent/session/handoff.ts).
 *
 * Readiness: the methods are registered as soon as the agent has joined the room (agent/main.ts), before the schema is
 * loaded and the session started, because the page calls as soon as the agent participant appears; a method that is
 * not registered yet is answered "Method not supported at destination" (UNSUPPORTED_METHOD) and the call is lost. A
 * call that arrives early waits for the session (`Readiness`, at most RPC_READY_WAIT_MS and never past the caller's
 * timeout), then runs; if the session is still not ready it fails with RpcError RPC_NOT_READY, which the page retries.
 * The identity, size and payload checks run before the wait.
 *
 * Trust: only the dispatching user's participant may call (identity check against the identities allowed for this job);
 * the tenant comes from the server-signed dispatch metadata, never from a payload. Payloads are size-checked and
 * zod-validated before anything runs; responses are tiny `RpcResponse` JSON. State changes go through
 * `SessionState.exclusive`, so a tap and a spoken turn never interleave. Writes show on the activity ring
 * (agent.activity): Saving for a confirm, Fixing + Saving for an undo or a move.
 *
 * Idempotence: a handed-off capture is replied to once per session (OncePerCapture), so the page's retries of
 * submit_text with the same capture_id never make the agent answer twice. voice.turn_start / voice.turn_end
 * (push-to-talk, capture_reply only) take no payload, answer at once and are idempotent (agent/session/push-to-talk.ts).
 */
import type { Room } from "@livekit/rtc-node";
import { z } from "zod";
import { RPC, type TableCtx } from "../contracts";
import { moveRecord, undoRecord, writeRecord } from "../db/write";
import { UUID_RE } from "../db/uuid";
import { buildRecord } from "../extract/record";
import { SubmitTextPayload } from "../session/handoff";
import { say } from "../session/process";
import type { SessionState } from "../session/state";
import { during } from "./activity";
import { ingestEvent, publishIngestEvent } from "./events";
import type { Readiness } from "./readiness";
import { fail, method, ok, submitTextHandler, TurnPayload, turnEndHandler, turnStartHandler, type IngestDeps } from "./rpc-method";

export { RPC_MAX_BYTES, RPC_READY_WAIT_MS, type IngestDeps } from "./rpc-method";

const Confirm = z.object({ turn_id: z.string().min(1).max(64) });
const Undo = z.object({ record_id: z.string().regex(UUID_RE) });
const Reassign = z.object({ record_id: z.string().regex(UUID_RE), table: z.string().min(1).max(200) });

/** The table the page named: the TableCtx key first (what events carry), then the collection key or label. */
function findTable(tables: TableCtx[], name: string): TableCtx | null {
  const n = name.trim().toLowerCase();
  return tables.find((t) => t.key === name) ?? tables.find((t) => t.collectionKey.toLowerCase() === n || t.label.toLowerCase() === n) ?? null;
}

/** An undo or a move from the page: Fixing + Saving on the activity ring while it is written. */
function fixing<T>(state: SessionState, fn: () => Promise<T>, table?: string): Promise<T> {
  return during(state.activity, "fixing", () => during(state.activity, "saving", fn, table));
}

/**
 * Registers every method on the agent's participant. Call right after joining the room; `ready` is resolved with the
 * handlers' dependencies once the session has started.
 */
export function registerIngestRpc(room: Room, ready: Readiness<IngestDeps>, allowed: () => Set<string>): void {
  const lp = room.localParticipant;
  if (!lp) throw new Error("registerIngestRpc: room is not connected");

  lp.registerRpcMethod(
    RPC.confirm,
    method(ready, allowed, Confirm, ({ turn_id }, { state, agent }) =>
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
        const target = table;
        const res = await during(
          state.activity,
          "saving",
          () =>
            writeRecord({
              tenantId: state.tenantId,
              sessionId: state.sessionId,
              turnId: p.turnId,
              table: target,
              data,
              source: "voice",
              transcript: p.transcript,
              routeInfo: { route: "confirm", via: "rpc", candidateKeys: p.candidateKeys, missing: p.missing },
              confidence: 1,
              timings: {},
              answersTurnId: p.turnId,
            }),
          target.label,
        );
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
    method(ready, allowed, Undo, ({ record_id }, { state, agent }) =>
      state.exclusive(async () => {
        const res = await fixing(state, () => undoRecord(state.tenantId, record_id));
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
    method(ready, allowed, Reassign, ({ record_id, table: name }, { state, agent }) =>
      state.exclusive(async () => {
        let table = findTable(state.schema.current().tables, name);
        if (!table) table = findTable((await state.schema.refresh()).tables, name);
        if (!table) return fail(`No table "${name}".`);
        const to = table;
        const res = await fixing(state, () => moveRecord(state.tenantId, record_id, to.collectionId, to), to.label);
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

  lp.registerRpcMethod(RPC.submitText, method(ready, allowed, SubmitTextPayload, submitTextHandler()));

  // Push-to-talk (capture_reply sessions): the nav-bar mic held and released (agent/session/push-to-talk.ts).
  lp.registerRpcMethod(RPC.turnStart, method(ready, allowed, TurnPayload, turnStartHandler()));
  lp.registerRpcMethod(RPC.turnEnd, method(ready, allowed, TurnPayload, turnEndHandler()));
}
