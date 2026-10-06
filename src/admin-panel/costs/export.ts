/**
 * The Costs export: a period's conversations, per-user costs or latency (one row per request kind and per step) as
 * flat rows, for CSV (one column per figure) or JSON (the contract's shapes as they are). Used by
 * /api/admin/costs/export. Latency columns are in ms; p50 / p95 are histogram estimates (src/lib/usage/latency.ts), and the latency rows end
 * with the histogram itself, one count column per bucket (le_100ms … gt_10000ms).
 */
import { conversationList, latencyOverview, userCosts, type ConversationSummary, type CostBreakdown, type LatencyFigures, type UserCostRow } from "@/lib/usage/costs";
import { bucketEdgesMs, HIST_SIZE, LATENCY_BOUNDS } from "@/lib/usage/latency";
import type { Period } from "@/lib/usage/report";
import { COMPONENTS, EXPORT_KEY } from "./costs-format";

export type ExportKind = "conversations" | "users" | "latency";

/** One latency export row: a request kind or a step (a stage timing, or a model call's step and model). */
export type LatencyExportRow = LatencyFigures & { type: "request" | "stage" | "call"; name: string; model: string | null };

/** The period's latency as flat rows: every request kind, then every step slowest first. */
export async function latencyRows(period: Period): Promise<LatencyExportRow[]> {
  const l = await latencyOverview(period);
  return [
    ...l.requests.map(({ kind, ...f }) => ({ type: "request" as const, name: kind, model: null, ...f })),
    ...l.steps.map(({ source, step, model, ...f }) => ({ type: source, name: step, model, ...f })),
  ];
}

/** Enough for any real period; the conversations are read a page at a time up to this many. */
const MAX_ROWS = 5000;
const PAGE = 500;

export async function exportRows(kind: "conversations", period: Period, userId?: string): Promise<ConversationSummary[]>;
export async function exportRows(kind: "users", period: Period): Promise<UserCostRow[]>;
export async function exportRows(kind: ExportKind, period: Period, userId?: string): Promise<ConversationSummary[] | UserCostRow[]> {
  if (kind === "users") return userCosts(period, MAX_ROWS);
  const rows: ConversationSummary[] = [];
  let before: Date | null = null;
  while (rows.length < MAX_ROWS) {
    const page = await conversationList(period, { userId, before, limit: PAGE });
    rows.push(...page);
    if (page.length < PAGE) break;
    before = page[page.length - 1].startedAt;
  }
  return rows.slice(0, MAX_ROWS);
}

type Cell = string | number | Date | null | undefined;

/** One USD column per cost component, in the dashboard's order: asr_usd, tts_usd, llm_build_usd, llm_ingest_usd, jev_usd, other_usd. */
const breakdownColumns = <T extends { breakdown: CostBreakdown }>(): [string, (row: T) => Cell][] =>
  COMPONENTS.map((c) => [`${EXPORT_KEY[c.key]}_usd`, (row: T) => row.breakdown[c.key]]);

const conversationColumns: [string, (c: ConversationSummary) => Cell][] = [
  ["conversation_id", (c) => c.id],
  ["user_id", (c) => c.userId],
  ["user_name", (c) => c.userName],
  ["user_email", (c) => c.userEmail],
  ["started_at", (c) => c.startedAt],
  ["ended_at", (c) => c.endedAt],
  ["duration_sec", (c) => c.durationSec],
  ["turns", (c) => c.turns],
  ["asr_seconds_sent", (c) => c.asrSecondsSent],
  ["asr_seconds_heard", (c) => c.asrSecondsHeard],
  ["tts_chars", (c) => c.ttsChars],
  ["tts_cached_chars", (c) => c.ttsCachedChars],
  ["tts_audio_sec", (c) => c.ttsAudioSec],
  ["tts_provider", (c) => c.ttsProvider],
  ["llm_input_tokens", (c) => c.llmInputTokens],
  ["llm_output_tokens", (c) => c.llmOutputTokens],
  ["jev_input_tokens", (c) => c.jevInputTokens],
  ["cost_usd", (c) => c.costUsd],
  ...breakdownColumns<ConversationSummary>(),
  ["timed_turns", (c) => c.turnLatency.timedTurns],
  ["turn_latency_avg_ms", (c) => c.turnLatency.avgMs],
  ["turn_latency_p50_ms", (c) => c.turnLatency.p50Ms],
  ["turn_latency_p95_ms", (c) => c.turnLatency.p95Ms],
];

const userColumns: [string, (u: UserCostRow) => Cell][] = [
  ["user_id", (u) => u.userId],
  ["name", (u) => u.name],
  ["email", (u) => u.email],
  ["conversations", (u) => u.conversations],
  ["conversation_sec", (u) => u.conversationSec],
  ["app_sec", (u) => u.appSec],
  ["active_days", (u) => u.activeDays],
  ["asr_seconds_sent", (u) => u.asrSecondsSent],
  ["tts_chars", (u) => u.ttsChars],
  ["tokens_build_input", (u) => u.llm.build.inputTokens],
  ["tokens_build_output", (u) => u.llm.build.outputTokens],
  ["tokens_build_usd", (u) => u.llm.build.costUsd],
  ["tokens_ingest_input", (u) => u.llm.ingest.inputTokens],
  ["tokens_ingest_output", (u) => u.llm.ingest.outputTokens],
  ["tokens_ingest_usd", (u) => u.llm.ingest.costUsd],
  ["cost_usd", (u) => u.costUsd],
  ...breakdownColumns<UserCostRow>(),
  ["ingest_requests", (u) => u.latency.ingest.count],
  ["ingest_avg_ms", (u) => u.latency.ingest.avgMs],
  ["ingest_p95_ms", (u) => u.latency.ingest.p95Ms],
  ["build_requests", (u) => u.latency.build.count],
  ["build_avg_ms", (u) => u.latency.build.avgMs],
  ["build_p95_ms", (u) => u.latency.build.p95Ms],
];

/**
 * The distribution: timed samples per latency bucket, one column each: le_100ms … le_10000ms (at most that many ms,
 * above the previous edge) and gt_10000ms.
 */
export const HIST_COLUMNS: string[] = Array.from({ length: HIST_SIZE }, (_, i) =>
  i < LATENCY_BOUNDS.length ? `le_${LATENCY_BOUNDS[i]}ms` : `gt_${bucketEdgesMs[i]}ms`,
);

const histColumns = <T extends { hist: readonly number[] }>(): [string, (row: T) => Cell][] => HIST_COLUMNS.map((name, i) => [name, (row: T) => row.hist[i] ?? 0]);

const latencyColumns: [string, (r: LatencyExportRow) => Cell][] = [
  ["type", (r) => r.type],
  ["name", (r) => r.name],
  ["model", (r) => r.model],
  ["count", (r) => r.count],
  ["timed", (r) => r.timed],
  ["errors", (r) => r.errors],
  ["error_rate", (r) => r.errorRate],
  ["avg_ms", (r) => r.avgMs],
  ["p50_ms", (r) => r.p50Ms],
  ["p95_ms", (r) => r.p95Ms],
  ["max_ms", (r) => r.maxMs],
  ...histColumns<LatencyExportRow>(),
];

/**
 * One CSV cell. Text that a spreadsheet would run as a formula (a name starting with =, +, - or @) is prefixed with
 * a quote, since names and emails are typed by users.
 */
function cell(v: Cell): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  const text = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csv<T>(columns: [string, (row: T) => Cell][], rows: T[]): string {
  const lines = [columns.map(([name]) => name).join(","), ...rows.map((r) => columns.map(([, get]) => cell(get(r))).join(","))];
  return `${lines.join("\r\n")}\r\n`;
}

export function conversationsCsv(rows: ConversationSummary[]) {
  return csv(conversationColumns, rows);
}

export function usersCsv(rows: UserCostRow[]) {
  return csv(userColumns, rows);
}

export function latencyCsv(rows: LatencyExportRow[]) {
  return csv(latencyColumns, rows);
}

/**
 * Rows for the JSON export: the contract's shapes as they are, except the breakdown, whose keys are the same component
 * names the CSV uses (asr, tts, llm_build, llm_ingest, jev, other) so both formats read alike.
 */
export function jsonRows<T extends { breakdown: CostBreakdown }>(rows: T[]) {
  return rows.map((row) => ({ ...row, breakdown: Object.fromEntries(COMPONENTS.map((c) => [EXPORT_KEY[c.key], row.breakdown[c.key]])) }));
}
