/**
 * Wire half of the voice agent's contracts: the names, payloads and events the agent (agent/), the web page and the
 * Expo app exchange over LiveKit. Field names on the wire stay snake_case. Server-only shapes (schema snapshots, turn
 * state, routes, turn logs) stay in agent/contracts.ts, which re-exports everything here. No LiveKit imports.
 */
import type { FieldLike } from "../domain/dto";
import { asLocation, type LocationValue } from "../location";

// ---------- Jev ----------

export const INTENTS = ["ingest", "query", "ingest_and_query", "correction", "other"] as const;
export type Intent = (typeof INTENTS)[number];

export const CORRECTION_KINDS = ["undo", "change_value", "move_table"] as const;
export type CorrectionKind = (typeof CORRECTION_KINDS)[number];

/** Option key meaning no table fits. */
export const NONE_FITS = "none_fits";

// ---------- Routing ----------

export type Alternative = { table: string; tableKey: string; collectionId: string; app: string; probability: number };

export type ClarifyReason =
  "none_fits" | "low_confidence" | "close_call" | "missing_fields" | "jev_unavailable" | "ambiguous_value";

// ---------- Events ----------

export type IngestEventStatus = "saved" | "needs_clarification" | "undone" | "updated" | "moved" | "confirmed";

/** A column of the event's table, enough for the page to draw an editable field for it. */
export type IngestColumn = Pick<FieldLike, "key" | "label" | "type" | "options">;

/** Published on the "ingest.events" text stream topic. Field names are the wire format (snake_case). */
export type IngestEvent = {
  record_id: string | null;
  turn_id: string;
  status: IngestEventStatus;
  table: string | null;
  table_key: string | null;
  collection_id: string | null;
  /** The app the table belongs to. */
  app: string | null;
  fields: Record<string, unknown>;
  /** The table's columns, in order: the page draws the entry's editable fields from them. */
  columns: IngestColumn[];
  confidence: number | null;
  alternatives: { table: string; table_key: string; collection_id: string; app: string; probability: number }[];
  /** What the agent said, for the transcript pane. */
  said: string | null;
  at: string;
};

export const INGEST_EVENTS_TOPIC = "ingest.events";
/**
 * Agent participant attribute naming who speaks the agent's lines (AGENT_TTS: "qwen", "kokoro", ...). "browser" means
 * the agent publishes no audio track and the page speaks its `lk.transcription` text with the Web Speech API.
 */
export const TTS_MODE_ATTRIBUTE = "ingest.tts";
export const RPC = {
  confirm: "ingest.confirm",
  undo: "ingest.undo",
  reassignTable: "ingest.reassign_table",
  submitText: "ingest.submit_text",
  revise: "ingest.revise",
} as const;

// ---------- RPC ----------

/** RPC request payloads (JSON strings on the wire). Responses are `{ok: true, ...} | {ok: false, error}`. */
export type RpcConfirm = { turn_id: string };
export type RpcUndo = { record_id: string };
export type RpcReassign = { record_id: string; table: string };
export type RpcSubmitText = { text: string };
/** The person picked the table (`collection_id`) and/or edited values of the entry waiting on `turn_id`. */
export type RpcRevise = { turn_id: string; collection_id?: string; data?: Record<string, RpcReviseValue> };
/** A value the held drawer can send: what a field holds, a place included (the agent's Revise schema accepts these). */
export type RpcReviseValue = string | number | boolean | null | LocationValue;

/**
 * The held drawer's edits as RpcRevise.data: primitives as they are, a place (an object) as its location value; anything
 * else is left out rather than sent for the agent to reject (which would drop the whole revise).
 */
export function reviseData(values: Readonly<Record<string, unknown>>): Record<string, RpcReviseValue> {
  const out: Record<string, RpcReviseValue> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (v && typeof v === "object" && !Array.isArray(v)) {
      const place = asLocation(v);
      if (place) out[k] = place;
    }
  }
  return out;
}
export type RpcResponse = { ok: true; event?: IngestEvent } | { ok: false; error: string };

/** The turn id a held capture's entry goes by in its session (agent/session/held.ts); the page matches events on it. */
export const heldTurnId = (captureId: string) => `held:${captureId}`;

/**
 * Job metadata the token route puts on the agent dispatch. `captureId`: a held web capture (needs_confirmation) the
 * session opens on, asking where it goes (the record button's drawer, src/components/HeldCaptureDrawer.tsx).
 */
export type DispatchMetadata = { tenantId: string; userId: string; captureId?: string };
