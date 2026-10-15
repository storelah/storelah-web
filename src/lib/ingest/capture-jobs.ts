/**
 * The server's capture jobs: the Postgres store and the processing step behind src/lib/ingest/jobs.ts, one queue per
 * process (kept on globalThis so a dev hot reload does not start a second one), and the resume sweep started from
 * src/instrumentation.ts.
 *
 * Processing calls the pipeline's `runCapture` with the accepted row's id (`captureId`): the pipeline writes its
 * outcome into that row (instead of inserting one), so the browser's capture id and the Logs page see one entry.
 */
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { runCapture, type CaptureInput, type CaptureResult, type CaptureSuggestion } from "@/lib/ai/pipeline";
import { db, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { getObjectBytes } from "@/lib/storage/s3";
import { mimeOfKey } from "@/lib/audio/formats";
import type { PreparedAudio } from "@/lib/audio/transcode";
import { canRetryStt } from "@/lib/capture-retry";
import { withUsageContext, type UsageContext } from "@/lib/usage/context";
import { recordRequest, recordStep } from "@/lib/usage/queue";
import { UNFILLED_PREFIX, type HeldPlaceOption } from "@/lib/held-reason";
import { hasCaptureFollowers, publishCapture } from "./capture-events";
import { readStage, readStageDetail } from "./stages";
import { createCaptureJobs, DEFAULTS, type CaptureStore, type JobRow, type NewJob } from "./jobs";

/**
 * What the route hands a fresh job: the bytes it already has, who it is for, when the request started, and when the row
 * was accepted and queued (`acceptedAt`, for timings.queued).
 */
export type CaptureJobExtra = {
  audio?: Buffer;
  usage?: UsageContext;
  startedAt?: number;
  acceptedAt?: number;
  /** The audio being re-encoded for speech-to-text, started by the route while it stored the upload. */
  prepared?: Promise<PreparedAudio>;
  /** Timings measured by the route and the browser (receive, transcode, clientStop), merged into captures.timings. */
  preTimings?: Record<string, number>;
};

const jobColumns = {
  id: t.captures.id,
  tenantId: t.captures.tenantId,
  kind: t.captures.kind,
  mediaKey: t.captures.mediaKey,
  transcript: t.captures.transcript,
  appId: t.captures.appId,
  userId: t.captures.userId,
  clientKey: t.captures.clientKey,
  status: t.captures.status,
  attempts: t.captures.attempts,
  updatedAt: t.captures.updatedAt,
};

const asJob = (r: Omit<JobRow, "kind"> & { kind: string }): JobRow => ({ ...r, kind: r.kind === "voice" ? "voice" : "text" });

/**
 * Tenant-scoped writes go through withTenant (RLS). The resume sweep and the claim run on the owner connection: the
 * sweep spans every tenant, and a claim is one guarded UPDATE by primary key.
 */
export const pgCaptureStore: CaptureStore = {
  async findByClientKey(tenantId, clientKey) {
    const [row] = await withTenant(tenantId, (tx) => tx.select(jobColumns).from(t.captures).where(eq(t.captures.clientKey, clientKey)).limit(1));
    return row ? asJob(row) : null;
  },
  async insert(job: NewJob) {
    return withTenant(job.tenantId, async (tx) => {
      const [row] = await tx
        .insert(t.captures)
        .values({ ...job, status: "processing" })
        .onConflictDoNothing({ target: [t.captures.tenantId, t.captures.clientKey] })
        .returning(jobColumns);
      if (row) return { row: asJob(row), created: true };
      // Two uploads of the same entry raced; the other one inserted it.
      const [existing] = await tx.select(jobColumns).from(t.captures).where(eq(t.captures.clientKey, job.clientKey!)).limit(1);
      return { row: asJob(existing), created: false };
    });
  },
  async claim(id, expectedAttempts) {
    const [row] = await db
      .update(t.captures)
      // A new attempt starts with no step and no routed table: a retry that fails before its first step write must
      // not inherit the last attempt's (nor show its "Filling in…" row while it backs off).
      .set({ attempts: sql`${t.captures.attempts} + 1`, updatedAt: sql`now()`, stage: null, stageDetail: null, collectionId: null })
      .where(and(eq(t.captures.id, id), eq(t.captures.status, "processing"), eq(t.captures.attempts, expectedAttempts)))
      .returning(jobColumns);
    return row ? asJob(row) : null;
  },
  async findStale(before, limit) {
    const rows = await db
      .select(jobColumns)
      .from(t.captures)
      .where(and(eq(t.captures.status, "processing"), lt(t.captures.updatedAt, before)))
      .orderBy(asc(t.captures.updatedAt))
      .limit(limit);
    return rows.map(asJob);
  },
  /**
   * Gives up on a capture. One that was already routed to a table this attempt (collection_id written, at routed /
   * extracting / saving) is not dropped: it is held in that table with `decision.unfilled`, so Logs shows it as
   * "Missing details" and the person can fill it in. Anything else is failed with the reason.
   */
  async fail(id, attempts, reason) {
    const routed = sql`(${t.captures.collectionId} is not null and ${t.captures.stage} in ('routed', 'extracting', 'saving'))`;
    const [row] = await db
      .update(t.captures)
      .set({
        status: sql`case when ${routed} then 'needs_confirmation' else 'failed' end`,
        error: sql`case when ${routed} then ${`${UNFILLED_PREFIX} ${reason}`} else ${reason} end`,
        decision: sql`case when ${routed} then ${t.captures.decision} || ${JSON.stringify({ unfilled: "extract_failed" })}::jsonb else ${t.captures.decision} end`,
        collectionId: sql`case when ${routed} then ${t.captures.collectionId} else null end`,
        stage: null,
        stageDetail: null,
        updatedAt: sql`now()`,
      })
      .where(and(eq(t.captures.id, id), eq(t.captures.status, "processing"), eq(t.captures.attempts, attempts)))
      .returning({ tenantId: t.captures.tenantId });
    if (row) publishFinal(row.tenantId, id);
  },
};

/** The final view to whoever follows this capture live (GET /api/captures/:id/events); read only when someone does. */
function publishFinal(tenantId: string, id: string) {
  if (!hasCaptureFollowers(id)) return;
  void captureView(tenantId, id)
    .then((view) => view && publishCapture(id, { type: "final", view }))
    .catch((e: Error) => console.warn(`capture ${id}: final view not published: ${e.message}`));
}

/** A capture's stage timings (captures.timings) as latency steps, so the dashboard shows where one ingestion's time goes. */
const STAGES = [
  ["queued", "capture.queued"],
  ["recent", "capture.recent"],
  ["listCollections", "capture.list_collections"],
  ["transcribe", "capture.transcribe"],
  ["storage", "capture.storage"],
  ["parse", "capture.parse"],
  ["decide", "capture.decide"],
  ["extract", "capture.extract"],
  ["extractWait", "capture.extract_wait"],
  ["receive", "capture.receive"],
  ["transcode", "capture.transcode"],
  ["sttWinner", "capture.stt_winner"],
  ["toRouted", "capture.to_routed"],
] as const;

/**
 * The early writes on a claimed row (transcript, step) are single UPDATEs on the owner connection, one round trip each
 * instead of withTenant's transaction (begin, tenant, role, update, commit): they touch only this row, found by its
 * primary key and its tenant, both taken from the row the job claimed (as the claim itself does), and never read
 * anything. Guarded on "processing" so a late write never touches a finished row.
 */
const ownRow = (row: JobRow) => and(eq(t.captures.id, row.id), eq(t.captures.tenantId, row.tenantId), eq(t.captures.status, "processing"));

/** Shows the transcript on the row as soon as speech-to-text returns it, so the card can show what was heard. */
function saveTranscript(row: JobRow, text: string) {
  publishCapture(row.id, { type: "transcript", transcript: text });
  void db
    .update(t.captures)
    .set({ transcript: text })
    .where(ownRow(row))
    .catch((e: Error) => console.warn(`capture ${row.id}: transcript not saved early: ${e.message}`));
}

/**
 * Shows the step a capture is starting on (captures.stage and stage_detail, src/lib/ingest/stages.ts: transcribing,
 * understanding, filing or routed {table, app, …}, extracting, saving): published at once to live followers (the
 * events route), and written to the row for everyone else. `routed` also writes collection_id, the table the entry now
 * belongs to whatever happens next (a later failure is held there, see pgCaptureStore.fail, and the app's table shows
 * it as a row being filled in); a new attempt clears it again at its first step. One UPDATE per step, fire-and-forget,
 * never on the critical path; the writes of one capture are chained, so a step never lands before the one it follows
 * (routed and saving can be a few ms apart).
 */
function stageWriter(row: JobRow) {
  let chain: Promise<unknown> = Promise.resolve();
  return (stage: t.CaptureStage, stageDetail: t.CaptureStageDetail | null) => {
    publishCapture(row.id, { type: "stage", stage, stageDetail });
    const collectionId = stage === "routed" ? (stageDetail?.collectionId ?? null) : stage === "transcribing" || stage === "understanding" ? null : undefined;
    chain = chain
      .then(() =>
        db
          .update(t.captures)
          .set({ stage, stageDetail, ...(collectionId !== undefined ? { collectionId } : {}) })
          .where(ownRow(row)),
      )
      .catch((e: Error) => console.warn(`capture ${row.id}: stage ${stage} not saved: ${e.message}`));
  };
}

/** One attempt: the audio (from the request, else from storage), the pipeline, the outcome on the row, the timings. */
export async function processCapture(row: JobRow, extra: CaptureJobExtra | undefined): Promise<void> {
  const usage: UsageContext = extra?.usage ?? { requestId: randomUUID(), userId: row.userId, tenantId: row.tenantId, flow: "ingest" };
  // A resumed job has no request start; its end-to-end time is measured from this attempt.
  const started = extra?.startedAt ?? Date.now();
  // Accepted → this job started (waiting for a free slot in the queue, and the claim): the first attempt only.
  const queuedMs = extra?.acceptedAt && row.attempts === 1 ? Date.now() - extra.acceptedAt : undefined;
  const kind = row.kind === "voice" ? "ingest.web_voice" : "ingest.web_text";
  await withUsageContext(usage, async () => {
    let audio: CaptureInput["audio"];
    if (row.kind === "voice") {
      if (!row.mediaKey) throw new Error("voice capture has no stored audio");
      const buffer = extra?.audio ?? (await getObjectBytes(row.mediaKey));
      // The re-encode the route started belongs to the first attempt only (a retry reads the bytes back from storage).
      const prepared = extra?.audio && row.attempts === 1 ? extra.prepared : undefined;
      audio = { buffer, mimeType: mimeOfKey(row.mediaKey), mediaKey: row.mediaKey, prepared };
    }
    // `captureId`: the pipeline fills this row rather than inserting one.
    const input: CaptureInput = {
      tenantId: row.tenantId,
      kind: row.kind,
      text: row.kind === "text" ? row.transcript : undefined,
      audio,
      appId: row.appId ?? undefined,
      captureId: row.id,
      queuedMs,
      requestStartedAt: row.attempts === 1 ? extra?.startedAt : undefined,
      preTimings: row.attempts === 1 ? extra?.preTimings : undefined,
      onTranscript: (text) => saveTranscript(row, text),
      onStageStart: stageWriter(row),
    };
    let result: CaptureResult;
    try {
      result = await runCapture(input);
    } catch (e) {
      recordRequest(kind, Date.now() - started, { error: true, context: usage });
      throw e;
    }
    const capture = result.capture;
    publishFinal(row.tenantId, row.id);
    // A capture that saved nothing ("failed": nothing heard, no match, nothing valid) counts as an error.
    recordRequest(kind, Date.now() - started, { error: capture.status === "failed", context: usage });
    const timings = (capture.timings ?? {}) as Record<string, number>;
    for (const [key, name] of STAGES) if (typeof timings[key] === "number") recordStep(name, timings[key], { context: usage });
  });
}

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

type Global = { captureJobs?: ReturnType<typeof createCaptureJobs<CaptureJobExtra>>; captureSweep?: ReturnType<typeof setInterval> };
const g = globalThis as unknown as Global;

/** This process's capture queue. CAPTURE_JOB_CONCURRENCY, CAPTURE_JOB_MAX_ATTEMPTS and CAPTURE_JOB_STALE_MS tune it. */
export function captureJobs() {
  return (g.captureJobs ??= createCaptureJobs<CaptureJobExtra>({
    store: pgCaptureStore,
    process: processCapture,
    concurrency: num(process.env.CAPTURE_JOB_CONCURRENCY, DEFAULTS.concurrency),
    maxAttempts: num(process.env.CAPTURE_JOB_MAX_ATTEMPTS, DEFAULTS.maxAttempts),
    staleMs: num(process.env.CAPTURE_JOB_STALE_MS, DEFAULTS.staleMs),
  }));
}

/**
 * One tap on the card's "Try again": a capture that ended because speech-to-text did not answer (canRetryStt) is run
 * again from its stored audio, Microsoft again. The row goes back to "processing" with a fresh attempt count (guarded,
 * so two taps start one run) and the job is scheduled; the card follows it as before. Null when it cannot be retried.
 */
export async function retryCapture(tenantId: string, id: string, usage: UsageContext): Promise<JobRow | null> {
  const row = await withTenant(tenantId, async (tx) => {
    const [cur] = await tx.select().from(t.captures).where(eq(t.captures.id, id)).limit(1);
    if (!cur || cur.kind !== "voice" || !cur.mediaKey || !canRetryStt(cur)) return null;
    const [updated] = await tx
      .update(t.captures)
      .set({ status: "processing", error: null, attempts: 0, stage: null, stageDetail: null, collectionId: null, updatedAt: sql`now()` })
      .where(and(eq(t.captures.id, id), eq(t.captures.status, "failed")))
      .returning(jobColumns);
    return updated ? asJob(updated) : null;
  });
  if (!row) return null;
  const started = Date.now();
  void captureJobs().schedule(row, { usage, startedAt: started, acceptedAt: started });
  return row;
}

const SWEEP_MS = 60_000;
const FIRST_SWEEP_MS = 5_000;

/**
 * Resumes abandoned captures shortly after boot, then once a minute (a job that hung, or one an instance that went
 * away had claimed). Idempotent: a second call does nothing. Timers are unref'd so they never keep a process alive.
 */
export function startCaptureSweeper() {
  if (g.captureSweep) return;
  const sweep = () =>
    captureJobs()
      .resume()
      .then((n) => n > 0 && console.info(`capture jobs: resumed ${n} unfinished capture(s)`))
      .catch((e: Error) => console.warn(`capture jobs: resume sweep failed: ${e.message}`));
  setTimeout(sweep, FIRST_SWEEP_MS).unref?.();
  g.captureSweep = setInterval(sweep, SWEEP_MS);
  g.captureSweep.unref?.();
}

/**
 * A capture as the dock and the Logs entry card show it (GET /api/captures/:id): the row, where it was filed, and for a
 * held capture the field definitions of every suggested table (`decision.suggestions` does not carry them, and "What
 * will be saved" shows them) and every table of the person's apps (`places`), so the picker can save it into any of
 * them. Null when not found.
 */
export async function captureView(tenantId: string, id: string): Promise<CaptureView | null> {
  return withTenant(tenantId, async (tx) => {
    const [cap] = await tx.select().from(t.captures).where(eq(t.captures.id, id)).limit(1);
    if (!cap) return null;
    const processing = cap.status === "processing";
    const stage = processing ? readStage(cap.stage) : null;
    const stageDetail = processing && stage ? readStageDetail(cap.stageDetail) : null;
    const transcript = cap.transcript || null;
    const suggested = ((cap.decision as { suggestions?: CaptureSuggestion[] }).suggestions ?? []).map((x) => x.collectionId);
    const ids = [...new Set([...(cap.collectionId ? [cap.collectionId] : []), ...suggested])];
    const fieldRows = ids.length ? await tx.select().from(t.fields).where(inArray(t.fields.collectionId, ids)).orderBy(asc(t.fields.position)) : [];
    const fieldsOf = (collectionId: string) => fieldRows.filter((f) => f.collectionId === collectionId);
    const held = cap.status === "needs_confirmation";
    const suggestionFields = held ? Object.fromEntries(suggested.map((c) => [c, fieldsOf(c)])) : undefined;
    // A held entry can be saved into any of the person's tables ("Another app…"), so it carries them all.
    const places = held
      ? await tx
          .select({ collectionId: t.collections.id, label: t.collections.label, appId: t.apps.id, appName: t.apps.name, appSlug: t.apps.slug, appIcon: t.apps.icon, appIconColor: t.apps.iconColor })
          .from(t.collections)
          .innerJoin(t.apps, eq(t.collections.appId, t.apps.id))
          .orderBy(desc(t.apps.createdAt), asc(t.collections.position))
      : undefined;
    if (!cap.collectionId) return { capture: cap, suggestionFields, places, stage, stageDetail, transcript };
    const [col] = await tx
      .select({ id: t.collections.id, key: t.collections.key, label: t.collections.label, appSlug: t.apps.slug, appName: t.apps.name, appIcon: t.apps.icon, appIconColor: t.apps.iconColor })
      .from(t.collections)
      .innerJoin(t.apps, eq(t.collections.appId, t.apps.id))
      .where(eq(t.collections.id, cap.collectionId))
      .limit(1);
    if (!col) return { capture: cap, suggestionFields, places, stage, stageDetail, transcript };
    return { capture: cap, collection: { ...col, fields: fieldsOf(col.id) }, suggestionFields, places, stage, stageDetail, transcript };
  });
}

export type CaptureView = CaptureResult & {
  /** collectionId -> its fields, for each of a held capture's suggested tables. */
  suggestionFields?: Record<string, t.Field[]>;
  /** For a held capture: every table of the person's apps, apps in the grid's order, to pick from. */
  places?: HeldPlaceOption[];
  /**
   * The step a "processing" capture is on now (captures.stage, src/lib/ingest/stages.ts): transcribing, understanding,
   * filing, extracting or saving; null before the first step and once it is final.
   */
  stage: t.CaptureStage | null;
  /** What that step works on: the table and app from filing on ({ table: "Expenses", app: "Money" }); else null. */
  stageDetail: t.CaptureStageDetail | null;
  /** What was heard, as soon as speech-to-text returned it (the typed text for a typed entry); null before. */
  transcript: string | null;
};
