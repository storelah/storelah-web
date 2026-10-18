/**
 * The pure half of a voice session with the ingest agent: what the web's useVoiceRoom (src/components/voice) and the
 * Expo app's (apps/mobile/src/features/voice) both do with what arrives over LiveKit, without LiveKit or React. The
 * attribute and topic names @livekit/agents publishes, the agent states and their words, how a transcript line and an
 * ingest event fold into what is on screen, the echo guard's and barge-in's numbers, and reading an RPC reply.
 */
import type { IngestEvent, IngestEventStatus, RpcResponse } from "./contracts";

/** Published by @livekit/agents (constants ATTRIBUTE_AGENT_STATE, TOPIC_TRANSCRIPTION, ATTRIBUTE_TRANSCRIPTION_*). */
export const AGENT_STATE_ATTRIBUTE = "lk.agent.state";
export const TRANSCRIPTION_TOPIC = "lk.transcription";
export const SEGMENT_ID_ATTRIBUTE = "lk.segment_id";
export const FINAL_ATTRIBUTE = "lk.transcription_final";

export type AgentState = "initializing" | "idle" | "listening" | "thinking" | "speaking";
export type Phase = "idle" | "connecting" | "connected";
export type TranscriptLine = { id: string; who: "you" | "agent"; text: string; final: boolean };

/** The status words of the Voice page. */
export const AGENT_STATE_LABEL: Record<AgentState, string> = {
  initializing: "Starting",
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

/** An entry card's status words (the tone of each stays with the platform's own Chip). */
export const INGEST_STATUS_LABEL: Record<IngestEventStatus, string> = {
  saved: "Saved",
  confirmed: "Confirmed",
  updated: "Updated",
  moved: "Moved",
  needs_clarification: "Needs an answer",
  undone: "Undone",
};

/** Alternative tables shown on an entry card. */
export const MAX_ALTERNATIVES = 4;

/** A probability (0..1) as a whole percent, e.g. 0.874 -> "87%". */
export function pct(p: number): string {
  return `${Math.round(p * 100)}%`;
}

/** The tables the router weighed for an entry, most likely first, at most MAX_ALTERNATIVES. */
export function topAlternatives(
  event: Pick<IngestEvent, "alternatives">,
  max = MAX_ALTERNATIVES,
): IngestEvent["alternatives"] {
  return [...(event.alternatives ?? [])].sort((a, b) => b.probability - a.probability).slice(0, max);
}

/** The held sheet's words: there the agent has just asked something, so idle reads as listening for the answer. */
export const HELD_AGENT_STATE_LABEL: Record<AgentState, string> = { ...AGENT_STATE_LABEL, idle: "Listening" };

/** Transcript lines kept on screen. */
export const MAX_LINES = 40;
/** Spoken lines kept in the voice panel's latency readout. */
export const MAX_SAMPLES = 8;
/** Barge-in: the local mic level (0..1) held above this for BARGE_IN_SAMPLES meter readings (100 ms apart). */
export const BARGE_IN_LEVEL = 0.06;
export const BARGE_IN_SAMPLES = 3;
/** The mic is unmuted this long after the last utterance ends, so the tail of the speech does not reach the agent. */
export const ECHO_TAIL_MS = 250;
/** How long an RPC to the agent may take. */
export const RPC_TIMEOUT_MS = 10_000;

/** The agent's state as its attribute names it, or null for anything else. */
export function agentStateOf(raw: string | undefined): AgentState | null {
  return raw != null && raw in AGENT_STATE_LABEL ? (raw as AgentState) : null;
}

/** While the app speaks the agent's lines itself (AGENT_TTS=browser) the agent has already left "speaking". */
export function shownAgentState(agent: AgentState | null, speaking: boolean): AgentState | null {
  return speaking ? "speaking" : agent;
}

/** The same entry again (a later status of the same record or turn) replaces the earlier card; anything new goes on top. */
export function mergeEvent(list: IngestEvent[], e: IngestEvent): IngestEvent[] {
  const i = list.findIndex((x) => (e.record_id != null && x.record_id === e.record_id) || x.turn_id === e.turn_id);
  if (i === -1) return [e, ...list];
  const next = list.slice();
  next[i] = e;
  return next;
}

/**
 * A transcript line folded in. The agent's own speech arrives as deltas (a second stream for the same segment carries
 * only the rest); the person's arrives as the whole text so far, so it replaces.
 */
export function upsertLine(all: TranscriptLine[], line: TranscriptLine, max = MAX_LINES): TranscriptLine[] {
  const i = all.findIndex((l) => l.id === line.id);
  if (i === -1) return [...all, line].slice(-max);
  const next = all.slice();
  const prev = next[i];
  const text = line.who === "agent" && !line.text.startsWith(prev.text) ? prev.text + line.text : line.text;
  next[i] = { ...line, text };
  return next;
}

/** A transcript stream's line id: who spoke and the segment it belongs to (else the stream's own id). */
export function lineId(
  who: TranscriptLine["who"],
  attrs: Record<string, string> | undefined,
  streamId: string,
): string {
  return `${who}:${attrs?.[SEGMENT_ID_ATTRIBUTE] ?? streamId}`;
}

/**
 * A segment's stream closed. The agent's delta streams never carry lk.transcription_final=true (rtc-node's
 * TextStreamWriter.close() takes no attributes): for the agent, the stream closing is the end of the segment.
 */
export function finalOnClose(who: TranscriptLine["who"], attrs: Record<string, string> | undefined): boolean {
  return who === "agent" || attrs?.[FINAL_ATTRIBUTE] === "true";
}

/** What was said last: the person's line when it came after the agent's, else the agent's. */
export function lastSaid(lines: TranscriptLine[]): TranscriptLine | null {
  let you = -1;
  let agent = -1;
  lines.forEach((l, i) => {
    if (l.who === "you") you = i;
    else agent = i;
  });
  if (you > agent) return lines[you];
  return agent >= 0 ? lines[agent] : null;
}

/** Every table seen this session (chosen or weighed), to move an entry to. */
export function sessionTables(events: IngestEvent[]): { key: string; label: string }[] {
  const tables = new Map<string, string>();
  for (const e of events) {
    if (e.table_key && e.table) tables.set(e.table_key, e.table);
    for (const a of e.alternatives ?? []) tables.set(a.table_key, a.table);
  }
  return [...tables].map(([key, label]) => ({ key, label }));
}

/**
 * One meter reading for barge-in: how many readings in a row the person has been loud while the app was speaking.
 * At BARGE_IN_SAMPLES the speech is cut off.
 */
export function loudReadings(previous: number, speaking: boolean, level: number): number {
  return speaking && level > BARGE_IN_LEVEL ? previous + 1 : 0;
}

/** An RPC reply read. Throws with the agent's own message when it answered `{ok: false}`. */
export function readRpcResponse(raw: string): { event?: IngestEvent } {
  const res = JSON.parse(raw) as RpcResponse;
  if (!res.ok) throw new Error(res.error);
  return res.event ? { event: res.event } : {};
}
