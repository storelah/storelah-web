/**
 * One structured log line per capture, so the server log (Railway) shows what routing and extraction did without a
 * database query: `[capture] {"evt":"capture",...}` at the end of every runCapture, and one with `status: "error"` and
 * the stage it reached when the attempt threw (the job retries it; see src/lib/ingest/jobs.ts).
 *
 * The line carries no personal data beyond the first TRANSCRIPT_CHARS characters of the transcript: the tenant is a
 * short hash of its id, and no error text is ever included: `reason` is a fixed code (the held kind, a failed
 * capture's code from failedCode, or the thrown error's class and code from failureCode). CAPTURE_LOG=off silences it (benchmarks, evals).
 *
 * Pure: the line is built from the capture row and what the wrapper observed (captureLine), and printed by logCapture.
 */
import { createHash } from "node:crypto";

export const TRANSCRIPT_CHARS = 40;

/** The capture row's parts the line reads (t.Capture, loosely: the evals pass dry-run rows too). */
export type LoggedCapture = {
  id: string;
  kind: string;
  status: string;
  transcript?: string | null;
  confidence?: number | null;
  error?: string | null;
  decision?: unknown;
  timings?: unknown;
  recordIds?: string[] | null;
};

/** What the wrapper around runCapture saw. */
export type CaptureObservation = {
  tenantId: string;
  captureId?: string;
  kind: string;
  /** The last stage the pipeline reported starting (transcribing, understanding, routed, …). */
  stage: string | null;
  /** Stage timings as reported (the row's timings win when there is a row). */
  timings: Record<string, number>;
  /** Whole runCapture call, ms. */
  ms: number;
  dryRun?: boolean;
};

/** A stable, short, non-reversible tag for a tenant id: enough to group one tenant's lines, never the id itself. */
export function tenantTag(tenantId: string): string {
  return createHash("sha256").update(`storelah:${tenantId}`).digest("hex").slice(0, 12);
}

const round3 = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 1000) / 1000 : undefined);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/** The first TRANSCRIPT_CHARS characters, on one line. */
export function clipTranscript(text: string | null | undefined): string | undefined {
  if (!text) return undefined;
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > TRANSCRIPT_CHARS ? `${one.slice(0, TRANSCRIPT_CHARS)}…` : one;
}

/**
 * The fields of one line. Confidence: `confidence` is what decided (the row's), `confidenceRaw` the fused route's own
 * (decision.rawConfidence; decision.targetConfidence on rows from before calibration), and `confidenceCalibrated` when
 * the tenant's curve was applied (decision.calibration.applied, src/lib/ingest/calibration.ts). `memory` counts the
 * similar past entries DECIDE saw, `noneDiscounted` marks a "none of these" that fill-ability outweighed, `duplicateOf`
 * the values step's dedup (src/lib/ingest/values.ts). The line is written for the capture runCapture just finished, so
 * it reads only what today's pipeline writes. Unknown parts are left out, not null.
 */
export function captureLine(obs: CaptureObservation, capture: LoggedCapture | null, failure?: unknown): Record<string, unknown> {
  const d = obj(capture?.decision);
  const stt = obj(d.stt);
  const target = obj(d.target);
  const app = obj(d.app);
  const rescued = obj(d.rescued);
  const calibration = obj(d.calibration);
  const route = obj(d.route);
  const suggestions = Array.isArray(d.suggestions) ? (d.suggestions as Record<string, unknown>[]) : [];
  const timings = { ...obs.timings, ...(obj(capture?.timings) as Record<string, number>) };
  const top = suggestions[0];
  const held = capture?.status === "needs_confirmation" ? heldKind(d) : undefined;
  const line: Record<string, unknown> = {
    evt: "capture",
    captureId: capture?.id ?? obs.captureId,
    tenant: tenantTag(obs.tenantId),
    kind: capture?.kind ?? obs.kind,
    status: capture?.status ?? "error",
    stage: obs.stage ?? (capture ? "done" : "start"),
    app: str(app.name) ?? str(top?.appName),
    table: str(target.label) ?? str(top?.label),
    held,
    confidence: round3(capture?.confidence),
    confidenceRaw: round3(d.rawConfidence ?? d.targetConfidence),
    confidenceCalibrated: calibration.applied === true ? round3(calibration.value) : round3(d.calibratedConfidence),
    memory: Array.isArray(d.memory) && d.memory.length ? d.memory.length : undefined,
    noneDiscounted: route.noneDiscounted === true || undefined,
    duplicateOf: str(d.duplicateOf),
    // The number check's kinds as fixed codes (unsaid, dropped, duplicate), never the values.
    numberCheck: Array.isArray(obj(d.numberCheck).kinds) ? (obj(d.numberCheck).kinds as unknown[]).filter((k): k is string => k === "unsaid" || k === "dropped" || k === "duplicate").join(",") || undefined : undefined,
    decideModel: str(d.model),
    extractPath: str(d.extractPath) ?? str(rescued.extractPath),
    records: capture?.recordIds?.length || undefined,
    stt: Object.keys(stt).length
      ? compact({
          route: str(stt.route),
          model: str(stt.model),
          attempts: typeof stt.attempts === "number" ? stt.attempts : undefined,
          hedged: stt.hedged === true || undefined,
          keyterms: typeof stt.keyterms === "number" && stt.keyterms > 0 ? stt.keyterms : undefined,
          failures: Array.isArray(stt.failures) && stt.failures.length ? stt.failures : undefined,
        })
      : undefined,
    timings,
    ms: obs.ms,
    // A fixed code, never the row's error text: a held entry's question names the person's own amounts.
    reason: held ?? changeCode(d, capture?.status) ?? (capture?.status === "failed" ? failedCode(capture.error) : undefined) ?? failureCode(failure),
    transcript: clipTranscript(capture?.transcript),
    dryRun: obs.dryRun || undefined,
  };
  return compact(line);
}

/**
 * Why an entry was held, as a fixed code: `unfilled:<why>` (`unfilled:extract_failed`: EXTRACT could not read it;
 * `unfilled:nothing_found` / `no_usable_values`: its answer held nothing usable), `numbers` (the model's numbers looked
 * wrong on two readings, src/lib/ingest/verify.ts) or `unsure`.
 */
function heldKind(d: Record<string, unknown>): string {
  if (str(d.unfilled)) return `unfilled:${String(d.unfilled)}`;
  return obj(d.numberCheck).held === true ? "numbers" : "unsure";
}

/**
 * A spoken change's ending as a fixed code, never its values: `changed`, `change_locked` (proposed for a locked table,
 * nothing changed) or `change_refused:<why>` (CHANGE_REFUSED's key, or `policy` / `invalid` for the table's own rule).
 */
function changeCode(d: Record<string, unknown>, status: string | undefined): string | undefined {
  const changed = obj(d.changed);
  if (Object.keys(changed).length) return changed.applied === true && status === "saved" ? "changed" : "change_locked";
  const refused = obj(d.changeRefused);
  return str(refused.reason) ? `change_refused:${String(refused.reason)}` : undefined;
}

/**
 * A failed capture's reason as a fixed code, from the pipeline's own fixed messages (src/lib/ai/pipeline.ts, asr.ts
 * STT_FAILED_MESSAGE, the limits' messages); anything else is plain `failed`, so no row text ever reaches the log.
 */
const FAILED_CODES: [RegExp, string][] = [
  [/^Couldn't hear that/, "stt_failed"],
  [/^Nothing was heard/, "nothing_heard"],
  [/^No app to save into/, "no_apps"],
  [/did not match any of your apps/, "no_match"],
  [/^Couldn't find what to change/, "change_refused:notFound"],
  [/^That only named the app/, "only_place"],
  [/^The mic only adds/, "edit_refused"],
  [/^This table (is full|only has room)|^A table can have at most|^An app can have at most/, "limit"],
];
export function failedCode(error: string | null | undefined): string {
  return (error && FAILED_CODES.find(([re]) => re.test(error))?.[1]) || "failed";
}

/** Without the keys whose value is undefined (JSON drops them anyway; this keeps the object as it prints). */
const compact = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/**
 * A thrown error as a code (its class, plus an internal code, its cause's code or an HTTP status when it carries one),
 * never its message: a failed query's message (DrizzleQueryError) lists its bound values, the transcript and the
 * tenant id among them. A database error reads as `DrizzleQueryError:57014` (the cause's SQLSTATE).
 */
export function failureCode(e: unknown): string | undefined {
  if (e === undefined || e === null) return undefined;
  if (!(e instanceof Error)) return "error";
  const extra = e as Error & { code?: unknown; status?: unknown; failures?: unknown };
  const cause = (e.cause && typeof e.cause === "object" ? e.cause : {}) as { code?: unknown };
  const code =
    typeof extra.code === "string" ? extra.code : typeof cause.code === "string" ? cause.code : typeof extra.status === "number" ? `http_${extra.status}` : undefined;
  const failures = Array.isArray(extra.failures) ? `[${extra.failures.join(",")}]` : "";
  // DrizzleQueryError leaves `name` as "Error"; its class says which error it is.
  const name = e.name && e.name !== "Error" ? e.name : e.constructor?.name || "Error";
  return `${name}${code ? `:${code}` : ""}${failures}`;
}

/**
 * failureCode, plus where it was thrown (the first stack frames, never the message) for anything but a database query
 * error: frames carry no values, while a query error's message and params can (a place's coordinates). For logs only.
 */
export function failureLog(e: unknown): string {
  const code = failureCode(e) ?? "error";
  if (!(e instanceof Error) || e.constructor?.name === "DrizzleQueryError" || "params" in e || "query" in e) return code;
  // The stack starts with the error's own text ("TypeError: …"), which can run over several lines: cut it by its
  // length, so a message line that happens to start with "at " is never taken for a frame.
  const stack = e.stack ?? "";
  const head = String(e);
  const rest = stack.startsWith(head) ? stack.slice(head.length) : "";
  const frames = rest
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("at "))
    .slice(0, 3);
  return frames.length ? `${code} (${frames.join(" < ")})` : code;
}

export function captureLogEnabled(): boolean {
  return process.env.CAPTURE_LOG !== "off";
}

/** Prints the line: info for a finished capture, warn for a thrown attempt or a failed capture. */
export function logCapture(obs: CaptureObservation, capture: LoggedCapture | null, failure?: unknown): void {
  if (!captureLogEnabled()) return;
  try {
    const line = captureLine(obs, capture, failure);
    const text = `[capture] ${JSON.stringify(line)}`;
    if (!capture || capture.status === "failed") console.warn(text);
    else console.info(text);
  } catch {
    // Logging never fails a capture.
  }
}

/** A per-stage warning on a failure the capture survives or rethrows: one line, internal codes only. */
export function warnStage(stage: string, obs: Pick<CaptureObservation, "tenantId" | "captureId">, detail: Record<string, unknown>): void {
  if (!captureLogEnabled()) return;
  console.warn(`[capture] ${JSON.stringify({ evt: "capture_stage_failed", stage, captureId: obs.captureId, tenant: tenantTag(obs.tenantId), ...detail })}`);
}
