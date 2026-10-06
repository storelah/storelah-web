/**
 * The `ingest.events` text stream: one JSON message per outcome (saved, needs_clarification, undone, updated, moved,
 * confirmed) so the web page can draw a card for each entry with confirm / undo / reassign buttons.
 *
 * Publishing is fire-and-forget: the agent speaks first and never waits on the data channel. Errors are logged only.
 *
 * Wire rules the page relies on: `turn_id` is the ORIGINAL turn of the entry (a clarification answered later keeps the
 * pending turn's id), and `record_id` is set as soon as a record exists; the page replaces a card by record_id, else by
 * turn_id.
 */
import type { Room } from "@livekit/rtc-node";
import { INGEST_EVENTS_TOPIC, type Alternative, type IngestEvent, type IngestEventStatus, type TableCtx } from "../contracts";

export function ingestEvent(input: {
  status: IngestEventStatus;
  turnId: string;
  recordId?: string | null;
  table?: TableCtx | null;
  fields?: Record<string, unknown>;
  confidence?: number | null;
  alternatives?: Alternative[];
  said?: string | null;
}): IngestEvent {
  return {
    record_id: input.recordId ?? null,
    turn_id: input.turnId,
    status: input.status,
    table: input.table?.label ?? null,
    table_key: input.table?.key ?? null,
    collection_id: input.table?.collectionId ?? null,
    app: input.table?.app.name ?? null,
    fields: input.fields ?? {},
    columns: (input.table?.fields ?? []).map((f) => ({ key: f.key, label: f.label, type: f.type, options: f.options })),
    confidence: input.confidence ?? null,
    alternatives: (input.alternatives ?? []).map((a) => ({ table: a.table, table_key: a.tableKey, collection_id: a.collectionId, app: a.app, probability: a.probability })),
    said: input.said ?? null,
    at: new Date().toISOString(),
  };
}

/** Sends the event to everyone in the room on the ingest topic. Never throws, never blocks the caller. */
export function publishIngestEvent(room: Room, event: IngestEvent, destinationIdentities?: string[]): void {
  const lp = room.localParticipant;
  if (!lp) {
    console.warn(`[agent] ingest event ${event.status} dropped: not connected`);
    return;
  }
  lp.sendText(JSON.stringify(event), { topic: INGEST_EVENTS_TOPIC, ...(destinationIdentities?.length ? { destinationIdentities } : {}) }).catch((e: Error) =>
    console.warn(`[agent] ingest event ${event.status} for turn ${event.turn_id} failed: ${e.message}`),
  );
}
