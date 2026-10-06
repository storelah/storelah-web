/**
 * Shared types of the voice agent. The router (agent/router), extraction (agent/extract), the worker (agent/session,
 * agent/db, agent/livekit) and the web page all speak these shapes, so each module can be built and tested alone.
 * Types only: no runtime code here.
 */
import type { App, Field } from "@/lib/db/schema";
import type { RouterThresholds } from "./config";
import type { Intent } from "@/lib/ingest/intent";
import type { Activity } from "@/lib/audio/activity";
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

// Shared with the web capture pipeline (src/lib/ingest): the parsers and the record builder live there.
export type { ValueRole, Candidate, ParsedValues, JevAnswer } from "@/lib/ingest/types";
export { NOT_MENTIONED } from "@/lib/ingest/types";

// ---------- Jev ----------

// Shared with the web capture pipeline, which asks the same intent question (src/lib/ingest/intent.ts).
export { INTENTS } from "@/lib/ingest/intent";
export type { Intent } from "@/lib/ingest/intent";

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

export type { Activity };
/**
 * Published on the "agent.activity" text stream topic whenever what the agent is doing changes (agent/livekit/activity.ts):
 * every activity going on now (several at once: thinking while a tool reads the data), in wedge order, and the short
 * line the record button's activity ring shows, naming the work: "Working out what you said", "Understanding what you
 * want", "Reading Expenses…", "Saving to Expenses", "Replying" (ACTIVITY_LINE). `active: []` means idle.
 */
export type AgentActivityEvent = { active: Activity[]; label: string; at: string };
/** RPC.turnStart / RPC.turnEnd: no payload. */
export type RpcTurn = Record<string, never>;
export const AGENT_ACTIVITY_TOPIC = "agent.activity";
/**
 * Agent participant attribute naming who speaks the agent's lines (AGENT_TTS: "qwen", "kokoro", ...). "browser" means
 * the agent publishes no audio track and the page speaks its `lk.transcription` text with the Web Speech API.
 */
export const TTS_MODE_ATTRIBUTE = "ingest.tts";
/**
 * Agent participant attribute set to "1" once the session has started and the RPC methods can act (agent/main.ts). The
 * methods are registered right after the agent joins, before that: a call made earlier waits for readiness (up to
 * RPC_READY_WAIT_MS) and then fails with RPC_NOT_READY, which the page retries (src/lib/audio/rpc-retry.ts).
 */
export const READY_ATTRIBUTE = "ingest.ready";
/** RpcError code of a call that arrived before the session was ready and waited too long (outside 1001–1999, which are LiveKit's). */
export const RPC_NOT_READY = 503;
export const RPC = {
  confirm: "ingest.confirm",
  undo: "ingest.undo",
  reassignTable: "ingest.reassign_table",
  submitText: "ingest.submit_text",
  /**
   * Push-to-talk (capture_reply sessions only; agent/session/push-to-talk.ts). No payload (an empty string or `{}`).
   * turn_start: the user pressed and holds the mic: the agent's speech stops at once, any partial user turn is cleared
   * and the agent starts listening. turn_end: the user let go: the agent stops listening and commits the held turn,
   * which is routed like any spoken turn (an empty or noise-only turn is ignored, nothing said). Both answer
   * `{ ok: true }` at once and are idempotent (a repeated start keeps the hold; an end without a hold does nothing).
   * A "voice" session (VAD turns) answers `{ ok: false, error }`.
   */
  turnStart: "voice.turn_start",
  turnEnd: "voice.turn_end",
} as const;

/** RPC request payloads (JSON strings on the wire). Responses are `{ok: true, ...} | {ok: false, error}`. */
export type RpcConfirm = { turn_id: string };
export type RpcUndo = { record_id: string };
export type RpcReassign = { record_id: string; table: string };
/**
 * A typed entry, or a web capture handed off to the agent (docs/architecture/capture-pipeline.md, "Intent & handoff"):
 * `capture_id` is the web capture (checked to be this tenant's and this user's), `intent` its Jev intent (used as the
 * route, so the agent asks Jev nothing for query / ingest_and_query / other), `already_saved` true when the web
 * pipeline saved the entry part. `intent` and `already_saved` are ignored without `capture_id`.
 */
export type RpcSubmitText = { text: string; capture_id?: string; intent?: Intent; already_saved?: boolean };
export type RpcResponse = { ok: true; event?: IngestEvent } | { ok: false; error: string };

/**
 * Why the session was opened: "voice" is the /voice page (the agent greets with "Ready."; VAD turn detection: the agent
 * hears whenever the user speaks), "capture_reply" the record button's voice channel, opened to answer a handed-off
 * capture (no greeting: the first thing heard is the acknowledgement of that capture; push-to-talk: the page publishes
 * the mic muted and the agent hears only between RPC.turnStart and RPC.turnEnd, so its own voice from a loudspeaker
 * can never interrupt it).
 */
export const DISPATCH_PURPOSES = ["voice", "capture_reply"] as const;
export type DispatchPurpose = (typeof DISPATCH_PURPOSES)[number];

/** Job metadata the token route puts on the agent dispatch. `purpose` is absent from older tokens: "voice". */
export type DispatchMetadata = { tenantId: string; userId: string; purpose?: DispatchPurpose };

// ---------- Observability ----------

export type TurnLog = {
  turn_id: string;
  session_id: string;
  source: TurnSource;
  /** "ignored": heard but not a turn (echo, filler, noise, the leaked ASR vocabulary, an empty push-to-talk turn); route_detail is the reason. */
  route: Route["kind"] | "ignored";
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
  /** Set when the turn replies to a web capture handed off to the agent (ingest.submit_text with capture_id). */
  capture_id?: string | null;
  /** The session's first capture reply only: ms from the agent joining the room to this turn's start (the RPC's arrival). */
  since_join_ms?: number | null;
  at: string;
};
