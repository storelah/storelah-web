/**
 * Shared types of the voice agent. The router (agent/router), extraction (agent/extract), the worker (agent/session,
 * agent/db, agent/livekit) and the web page all speak these shapes, so each module can be built and tested alone.
 * The wire half (intents, events, RPC names and payloads, dispatch metadata) lives in @storelah/shared/voice/contracts
 * so the Expo app speaks it too; it is re-exported here so agent code keeps importing from this file.
 */
import type { App, Field } from "@/lib/db/schema";
import type { Alternative, ClarifyReason, CorrectionKind, IngestColumn } from "@storelah/shared/voice/contracts";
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
  /**
   * The tables (collection ids) in which the person set, changed or cleared a place in the held drawer (an ingest.revise
   * with a location field). Only ever added to, so a round trip through another table keeps it. Saving into one of
   * them never attaches the device's position (writeRecord marks the capture `placeSet`).
   */
  placeSetIn?: string[];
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

// ---------- Wire format (shared with the web page and the Expo app) ----------

export {
  INTENTS,
  CORRECTION_KINDS,
  NONE_FITS,
  INGEST_EVENTS_TOPIC,
  TTS_MODE_ATTRIBUTE,
  RPC,
  heldTurnId,
  reviseData,
} from "@storelah/shared/voice/contracts";
export type {
  Intent,
  CorrectionKind,
  Alternative,
  ClarifyReason,
  IngestEventStatus,
  IngestColumn,
  IngestEvent,
  RpcConfirm,
  RpcUndo,
  RpcReassign,
  RpcSubmitText,
  RpcRevise,
  RpcReviseValue,
  RpcResponse,
  DispatchMetadata,
} from "@storelah/shared/voice/contracts";

/**
 * Compile-time check: a drizzle `fields` row stays assignable to the shared IngestColumn (built on FieldLike), so the
 * agent can publish a table's fields as event columns unchanged. Fails the type-check if the two drift apart.
 */
type AssignableTo<T extends U, U> = T;
export type FieldAsIngestColumn = AssignableTo<Field, IngestColumn>;

// ---------- Jev ----------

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

export type ProposedRecord = {
  table: TableCtx;
  data: Record<string, unknown>;
  missing: string[];
  /** min(table probability, labels used, picks used). */
  confidence: number;
  alternatives: Alternative[];
};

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
