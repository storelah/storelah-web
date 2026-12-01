/**
 * The capture job's steps as GET /api/captures/:id reports them (captures.stage + captures.stage_detail), in pure rules
 * shared by the pipeline (src/lib/ai/pipeline.ts) and its tests (agent/tests/capture-stages.test.ts). Each step is
 * written when it STARTS, so the card always names what the server is doing now, never a guess ahead of it:
 *
 *   voice:  transcribing ─▶ understanding ─▶ routed {table, app, appSlug, collectionId} ─▶ [extracting] ─▶ saving
 *   text:                   understanding ─┘  (held: filing {table, app} instead, and no saving)
 *                                             (extracting only when the LLM fills the entry in)
 *
 * "understanding" is the single Jev call that answers the table and the labels together. "routed" means a table won
 * with confidence: the entry goes there whatever happens next (a failure after it is held in that table, never
 * dropped), and its table shows a pending row while the values are filled in. It is not saved yet: the card keeps
 * saying what the server is doing and says saved only once the capture is ("saved"). "filing" is the held path's table,
 * the closest one, which the question will offer. A capture that ends without saving (nothing heard, no match, held
 * for confirmation) stops where it was; its final status says the rest. ("uploading" is the browser's own step, before
 * the job exists.)
 */
import type { CaptureStage, CaptureStageDetail } from "../domain/enums";

export type StageStep = { stage: CaptureStage; detail: CaptureStageDetail | null };

/** The names older jobs wrote (captures.stage has no check constraint), read as today's. */
const LEGACY: Record<string, CaptureStage> = { deciding: "understanding" };
const KNOWN = new Set<string>(["transcribing", "understanding", "filing", "routed", "extracting", "saving"]);

/** A stored stage as the view reports it: today's names only, null for anything unknown. */
export function readStage(raw: string | null | undefined): CaptureStage | null {
  if (!raw) return null;
  if (KNOWN.has(raw)) return raw as CaptureStage;
  return LEGACY[raw] ?? null;
}

/**
 * A stored stage_detail as the view reports it: only non-empty `table`, `app`, `appSlug` and `collectionId` strings;
 * null when it names neither a table nor an app.
 */
export function readStageDetail(raw: unknown): CaptureStageDetail | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out: CaptureStageDetail = {};
  for (const k of ["table", "app", "appSlug", "collectionId"] as const) if (typeof r[k] === "string" && r[k]) out[k] = r[k];
  return out.table || out.app ? out : null;
}

/**
 * Reports steps to `emit` in order, carrying the table named at "filing" or "routed" onto the steps after it
 * (extracting and saving are about that same table). A step repeated with the same detail is not reported twice.
 */
export function stageReporter(emit: ((step: StageStep) => void) | undefined) {
  let detail: CaptureStageDetail | null = null;
  let last = "";
  return (stage: CaptureStage, next?: CaptureStageDetail | null) => {
    if (stage === "transcribing" || stage === "understanding") detail = null;
    if (next) detail = next;
    const key = `${stage}|${detail?.table ?? ""}|${detail?.app ?? ""}`;
    if (key === last) return;
    last = key;
    emit?.({ stage, detail });
  };
}

/** What a capture went through, for the expected sequence (tests, docs). */
export type CapturePath = {
  /** A voice capture transcribed now (not a forced re-run of a stored transcript). */
  transcribed: boolean;
  /** The table it is filed in (the chosen one, or the top suggestion of a held capture); null: nothing fits. */
  table: { label: string; appName: string; appSlug?: string; id?: string } | null;
  /** Held for confirmation (not sure of the table): "filing" the closest one instead of "routed". */
  held?: boolean;
  /** EXTRACT ran (every web capture that reaches a table; the voice agent's record builder may skip it). */
  llm: boolean;
  /** Records are written (status "saved"). */
  saves: boolean;
  /** Nothing was heard: the capture fails right after speech-to-text. */
  empty?: boolean;
  /**
   * It changes one entry (a preview's "Change by voice", or a change the dock mic heard and found): never routed or
   * extracted; "saving" to that entry's table once the change is read and goes through (pipeline.ts changeEntry).
   */
  change?: { table: string; app: string; applied: boolean };
};

/** The steps the pipeline reports for a path, in order: the planner the pipeline follows. */
export function stagePlan(p: CapturePath): StageStep[] {
  const out: StageStep[] = [];
  const report = stageReporter((s) => out.push(s));
  if (p.transcribed) report("transcribing");
  if (p.empty) return out;
  report("understanding");
  if (p.change) {
    if (p.change.applied) report("saving", { table: p.change.table, app: p.change.app });
    return out;
  }
  if (!p.table) return out;
  if (p.held) report("filing", { table: p.table.label, app: p.table.appName });
  else report("routed", { table: p.table.label, app: p.table.appName, ...(p.table.appSlug ? { appSlug: p.table.appSlug } : {}), ...(p.table.id ? { collectionId: p.table.id } : {}) });
  if (p.llm) report("extracting");
  if (p.saves) report("saving");
  return out;
}
