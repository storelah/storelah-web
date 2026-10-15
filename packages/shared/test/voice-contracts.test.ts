/**
 * The voice agent's wire format (packages/shared/src/voice/contracts.ts): RPC method names, topic and attribute names,
 * the held-capture turn id, and an IngestEvent fixture. These strings cross the LiveKit wire between the agent, the
 * web page and the Expo app, so a rename here breaks a running client.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CORRECTION_KINDS,
  INGEST_EVENTS_TOPIC,
  INTENTS,
  NONE_FITS,
  RPC,
  TTS_MODE_ATTRIBUTE,
  heldTurnId,
  type IngestColumn,
  type IngestEvent,
  type RpcResponse,
  type RpcRevise,
} from "../src/voice/contracts";
import type { FieldDTO } from "../src/domain/dto";

test("voice contracts: RPC method, topic and attribute names are the wire strings", () => {
  assert.deepEqual(RPC, {
    confirm: "ingest.confirm",
    undo: "ingest.undo",
    reassignTable: "ingest.reassign_table",
    submitText: "ingest.submit_text",
    revise: "ingest.revise",
  });
  assert.equal(INGEST_EVENTS_TOPIC, "ingest.events");
  assert.equal(TTS_MODE_ATTRIBUTE, "ingest.tts");
  assert.equal(NONE_FITS, "none_fits");
  assert.deepEqual([...INTENTS], ["ingest", "query", "ingest_and_query", "correction", "other"]);
  assert.deepEqual([...CORRECTION_KINDS], ["undo", "change_value", "move_table"]);
});

test("voice contracts: a held capture's entry goes by held:<captureId>", () => {
  assert.equal(heldTurnId("cap-123"), "held:cap-123");
  assert.equal(heldTurnId(""), "held:");
});

test("voice contracts: an IngestEvent fixture keeps its snake_case wire shape through JSON", () => {
  const field: FieldDTO = {
    id: "f1",
    tenantId: "t",
    collectionId: "col-1",
    key: "amount",
    label: "Amount",
    type: "currency",
    required: false,
    options: {},
    description: "",
    position: 0,
  };
  // A field row narrows to a column without a cast.
  const column: IngestColumn = field;
  const event: IngestEvent = {
    record_id: "rec-1",
    turn_id: heldTurnId("cap-1"),
    status: "saved",
    table: "Expenses",
    table_key: "t0",
    collection_id: "col-1",
    app: "Money",
    fields: { amount: 12.5 },
    columns: [{ key: column.key, label: column.label, type: column.type, options: column.options }],
    confidence: 0.92,
    alternatives: [{ table: "Income", table_key: "t1", collection_id: "col-2", app: "Money", probability: 0.05 }],
    said: "Saved 12.50 to Expenses.",
    at: "2026-10-15T09:00:00+08:00",
  };
  const response: RpcResponse = { ok: true, event };
  const wire = JSON.parse(JSON.stringify(response)) as RpcResponse;
  assert.deepEqual(wire, response);
  assert.ok(wire.ok);
  assert.deepEqual(Object.keys(wire.event ?? {}).sort(), [
    "alternatives",
    "app",
    "at",
    "collection_id",
    "columns",
    "confidence",
    "fields",
    "record_id",
    "said",
    "status",
    "table",
    "table_key",
    "turn_id",
  ]);
  assert.deepEqual(wire.event?.columns, [{ key: "amount", label: "Amount", type: "currency", options: {} }]);

  const revise: RpcRevise = { turn_id: event.turn_id, collection_id: "col-2" };
  assert.deepEqual(JSON.parse(JSON.stringify(revise)), { turn_id: "held:cap-1", collection_id: "col-2" });
  const failed: RpcResponse = { ok: false, error: "not_found" };
  assert.equal(failed.ok, false);
});
