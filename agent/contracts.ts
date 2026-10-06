/**
 * Shared types of the voice agent. The router (agent/router), extraction (agent/extract), the worker (agent/session,
 * agent/db, agent/livekit) and the web page all speak these shapes, so each module can be built and tested alone.
 * Types only: no runtime code here.
 */
import type { App, Field } from "@/lib/db/schema";
import type { RouterThresholds } from "./config";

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
  /** Local date YYYY-MM-DD and ISO time with offset, in AgentConfig.timeZone. */
  today: string;
  now: string;
};

// ---------- Deterministic parsing ----------

export type ValueRole = "amount" | "number" | "quantity" | "date" | "datetime";

export type Candidate = {
  /** Option key used when Jev has to pick among several (c0, c1, …). */
  key: string;
  role: ValueRole;
  /** number for amount/number/quantity; YYYY-MM-DD for date; ISO string for datetime. */
  value: number | string;
  /** The words it came from, as said. */
  text: string;
  span: [number, number];
  /** Currency or unit when said ("RM", "ringgit", "kg", "km"). */
  unit?: string;
};

export type ParsedValues = {
  candidates: Candidate[];
  /** True when the text looks like an entry even without Jev (an amount, a quantity with unit, a date word). */
  looksLikeIngest: boolean;
};

// ---------- Jev ----------

export const INTENTS = ["ingest", "query", "ingest_and_query", "correction", "other"] as const;
export type Intent = (typeof INTENTS)[number];

export const CORRECTION_KINDS = ["undo", "change_value", "move_table"] as const;
export type CorrectionKind = (typeof CORRECTION_KINDS)[number];

/** Option key meaning no table fits. */
export const NONE_FITS = "none_fits";
/** Option key meaning the entry says nothing about a select field. */
export const NOT_MENTIONED = "not_mentioned";

export type JevAnswer = { choice: string; probabilities: Record<string, number>; confidence: number };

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

export type Alternative = { table: string; tableKey: string; probability: number };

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

/** Published on the "ingest.events" text stream topic. Field names are the wire format (snake_case). */
export type IngestEvent = {
  record_id: string | null;
  turn_id: string;
  status: IngestEventStatus;
  table: string | null;
  table_key: string | null;
  fields: Record<string, unknown>;
  confidence: number | null;
  alternatives: { table: string; table_key: string; probability: number }[];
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
} as const;

/** RPC request payloads (JSON strings on the wire). Responses are `{ok: true, ...} | {ok: false, error}`. */
export type RpcConfirm = { turn_id: string };
export type RpcUndo = { record_id: string };
export type RpcReassign = { record_id: string; table: string };
export type RpcSubmitText = { text: string };
export type RpcResponse = { ok: true; event?: IngestEvent } | { ok: false; error: string };

/** Job metadata the token route puts on the agent dispatch. */
export type DispatchMetadata = { tenantId: string; userId: string };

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
