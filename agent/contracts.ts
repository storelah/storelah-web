/**
 * Shared types of the voice agent. The router (agent/router), extraction (agent/extract), the worker (agent/session,
 * agent/db, agent/livekit) and the web page all speak these shapes, so each module can be built and tested alone.
 * Types only: no runtime code here.
 */
import type { App, Field } from "@/lib/db/schema";
import type { RouterThresholds } from "./config";
import type { JevAnswer, ParsedValues } from "@/lib/ingest/types";

// ---------- Schema, cached per session ----------

/** One table the user can dictate into. `key` is the short option key Jev sees (t0, t1, …), never the uuid. */
export type TableCtx = {
  key: string;
  collectionId: string;
  collectionKey: string;
  label: string;
  description: string;
  app: Pick<App, "id" | "name" | "slug" | "description">;
  fields: Field[];
  /** Field keys an entry must have before it is saved (see AgentConfig.requireAmount). */
  requiredFieldKeys: string[];
};

export type SchemaSnapshot = {
  tenantId: string;
  tables: TableCtx[];
  /** Changes whenever the snapshot is reloaded; part of every turn log. */
  version: string;
  loadedAt: number;
};

// ---------- One user turn ----------

export type TurnSource = "voice" | "text";

export type HistoryLine = { role: "user" | "agent"; text: string };

/** A record waiting on the user's answer to a clarifying question. */
export type PendingRecord = {
  turnId: string;
  transcript: string;
  /** Chosen table, when binning succeeded and only fields are missing. */
  tableKey: string | null;
  /** Top 1–2 table keys offered in the question when binning failed. */
  candidateKeys: string[];
  data: Record<string, unknown>;
  missing: string[];
  /** What the agent asked, verbatim (also the last agent line in history). */
  question: string;
  createdAt: number;
  /**
   * A web capture the pipeline held (needs_confirmation) that this session was opened to settle (DispatchMetadata
   * `captureId`): the write confirms that capture instead of adding a new one.
   */
  captureId?: string;
  /** The entry as the pipeline already built it for each offered table (table key -> data); a reply fills in around it. */
  seeded?: Record<string, Record<string, unknown>>;
};

export type TurnState = {
  turnId: string;
  transcript: string;
  source: TurnSource;
  /** Last N turns before this one, oldest first. */
  history: HistoryLine[];
  pending: PendingRecord | null;
  /** The record this session saved most recently: the target of a correction ("no, 50", "undo that"). */
  last: { recordId: string; tableKey: string; data: Record<string, unknown> } | null;
  /**
   * The session was opened to settle one held entry (SessionState.focus): every reply that is not plainly a question
   * or chat is an answer about that entry, never a new one.
   */
  focused?: boolean;
  /** Local date YYYY-MM-DD and ISO time with offset, in AgentConfig.timeZone. */
  today: string;
  now: string;
};

// ---------- Deterministic parsing ----------

// Shared with the web capture pipeline (src/lib/ingest): the parsers and the record builder live there.
export type { ValueRole, Candidate, ParsedValues, JevAnswer } from "@/lib/ingest/types";
export { NOT_MENTIONED } from "@/lib/ingest/types";

// ---------- Jev ----------

export const INTENTS = ["ingest", "query", "ingest_and_query", "correction", "other"] as const;
export type Intent = (typeof INTENTS)[number];

export const CORRECTION_KINDS = ["undo", "change_value", "move_table"] as const;
export type CorrectionKind = (typeof CORRECTION_KINDS)[number];

/** Option key meaning no table fits. */
export const NONE_FITS = "none_fits";

export type RouterCall = {
  turnId: string;
  transcript: string;
  parsed: ParsedValues;
  /** null when Jev failed or timed out. */
  answers: Record<string, JevAnswer> | null;
  error: "timeout" | "error" | "unavailable" | null;
  errorMessage?: string;
  model: string | null;
  /** Jev round-trip, or time until giving up. */
  ms: number;
};

// ---------- Routing ----------

export type Alternative = { table: string; tableKey: string; collectionId: string; app: string; probability: number };

export type ProposedRecord = {
  table: TableCtx;
  data: Record<string, unknown>;
  missing: string[];
  /** min(table probability, labels used, picks used). */
  confidence: number;
  alternatives: Alternative[];
};

export type ClarifyReason = "none_fits" | "low_confidence" | "close_call" | "missing_fields" | "jev_unavailable" | "ambiguous_value";

export type Route =
  | { kind: "save"; record: ProposedRecord; alsoAnswer: boolean; say: string }
  | { kind: "clarify"; reason: ClarifyReason; pending: PendingRecord; alternatives: Alternative[]; alsoAnswer: boolean; say: string }
  | { kind: "correct"; action: CorrectionKind; patch?: Record<string, unknown>; tableKey?: string; say: string | null }
  | { kind: "llm"; reason: "query" | "other" | "low_intent" | "jev_failed" };

export type DecideInput = {
  call: RouterCall;
  schema: SchemaSnapshot;
  turn: TurnState;
  thresholds: RouterThresholds;
};

// ---------- Writes and events ----------

export type WriteResult = { recordId: string; created: boolean; captureId: string | null };

export type IngestEventStatus = "saved" | "needs_clarification" | "undone" | "updated" | "moved" | "confirmed";

/** A column of the event's table, enough for the page to draw an editable field for it. */
export type IngestColumn = Pick<Field, "key" | "label" | "type" | "options">;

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

/** RPC request payloads (JSON strings on the wire). Responses are `{ok: true, ...} | {ok: false, error}`. */
export type RpcConfirm = { turn_id: string };
export type RpcUndo = { record_id: string };
export type RpcReassign = { record_id: string; table: string };
export type RpcSubmitText = { text: string };
/** The person picked the table (`collection_id`) and/or edited values of the entry waiting on `turn_id`. */
export type RpcRevise = { turn_id: string; collection_id?: string; data?: Record<string, unknown> };
export type RpcResponse = { ok: true; event?: IngestEvent } | { ok: false; error: string };

/** The turn id a held capture's entry goes by in its session (agent/session/held.ts); the page matches events on it. */
export const heldTurnId = (captureId: string) => `held:${captureId}`;

/**
 * Job metadata the token route puts on the agent dispatch. `captureId`: a held web capture (needs_confirmation) the
 * session opens on, asking where it goes (the record button's drawer, src/components/HeldCaptureDrawer.tsx).
 */
export type DispatchMetadata = { tenantId: string; userId: string; captureId?: string };

// ---------- Observability ----------

export type TurnLog = {
  turn_id: string;
  session_id: string;
  source: TurnSource;
  route: Route["kind"];
  route_detail: string;
  intent: string | null;
  intent_p: number | null;
  table: string | null;
  table_probabilities: Record<string, number>;
  jev_error: RouterCall["error"];
  /** ms from end of speech (or text submit) to each milestone; null when not reached. */
  t: { end_of_speech: 0; jev_done: number | null; db_done: number | null; first_tts_audio: number | null };
  jev_ms: number | null;
  /**
   * Characters of this turn's replies sent to the TTS provider (billed) and served from the phrase cache (free).
   * null when the session has no server TTS (browser voice). Counted until the reply finished playing.
   */
  tts_chars: number | null;
  tts_cached_chars: number | null;
  schema_version: string;
  at: string;
};
