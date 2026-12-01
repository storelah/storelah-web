/**
 * The server's capture jobs: the Postgres store and the processing step behind src/lib/ingest/jobs.ts, one queue per
 * process (kept on globalThis so a dev hot reload does not start a second one), and the resume sweep started from
 * src/instrumentation.ts.
 *
 * Processing calls the pipeline's `runCapture` with the accepted row's id (`captureId`): the pipeline writes its
 * outcome into that row (instead of inserting one), so the browser's capture id and the Notifications page see one entry.
 */
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { runCapture, type CaptureInput, type CaptureResult, type CaptureSuggestion } from "@/lib/ai/pipeline";
import { db, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { getObjectBytes } from "@/lib/storage/s3";
import { captureRowEntries, wantsLocation, withRecordPlaces } from "@storelah/shared/location";
import { withUsageContext, type UsageContext } from "@/lib/usage/context";
import { recordRequest, recordStep } from "@/lib/usage/queue";
import { captureOutcome, changedEntry, UNREAD_NOTE, type CaptureOutcome, type ChangedEntry, type HeldPlaceOption } from "@/lib/held-reason";
import { hasCaptureFollowers, publishCapture } from "./capture-events";
import { readStage, readStageDetail } from "./stages";
import { failureCode } from "./capture-log";
import { envNum } from "./config";
import { createCaptureJobs, DEFAULTS, type CaptureStore, type JobRow, type NewJob } from "./jobs";

/**
 * What the route hands a fresh job: the bytes it already has (and their upload, when still running), who it is for,
 * when the request started, and when the row was accepted and queued (`acceptedAt`, for timings.queued).
 */
export type CaptureJobExtra = {
  audio?: Buffer;
  /** The route's upload of `audio` to storage, still running: transcription starts without waiting for it. */
  uploaded?: Promise<unknown>;
  usage?: UsageContext;
  startedAt?: number;
  acceptedAt?: number;
  /** Handler start → the upload's body read in full (timings.receive), for a voice capture. */
  receiveMs?: number;
};

const jobColumns = {
  id: t.captures.id,
  tenantId: t.captures.tenantId,
  kind: t.captures.kind,
  mediaKey: t.captures.mediaKey,
  transcript: t.captures.transcript,
  appId: t.captures.appId,
  recordId: t.captures.recordId,
  mayChange: t.captures.mayChange,
  userId: t.captures.userId,
  clientKey: t.captures.clientKey,
  recordedAt: t.captures.recordedAt,
  status: t.captures.status,
  attempts: t.captures.attempts,
  updatedAt: t.captures.updatedAt,
  createdAt: t.captures.createdAt,
};

const asJob = (r: Omit<JobRow, "kind"> & { kind: string }): JobRow => ({ ...r, kind: r.kind === "voice" ? "voice" : "text" });

/**
 * Tenant-scoped writes go through withTenant (RLS). The resume sweep and the claim run on the owner connection: the
 * sweep spans every tenant, and a claim is one guarded UPDATE by primary key.
 */
export const pgCaptureStore: CaptureStore = {
  async findByClientKey(tenantId, clientKey) {
    const [row] = await withTenant(tenantId, (tx) => tx.select(jobColumns).from(t.captures).where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.clientKey, clientKey))).limit(1));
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
      const [existing] = await tx.select(jobColumns).from(t.captures).where(and(eq(t.captures.tenantId, job.tenantId), eq(t.captures.clientKey, job.clientKey!))).limit(1);
      return { row: asJob(existing), created: false };
    });
  },
  async claim(id, expectedAttempts) {
    const [row] = await db
      .update(t.captures)
      // A new attempt starts with no step (so the table hides its "Saving…" row while it backs off and starts over).
      // collection_id stays: the table an earlier attempt routed the entry to, where giving up still holds it (fail).
      .set({ attempts: sql`${t.captures.attempts} + 1`, updatedAt: sql`now()`, stage: null, stageDetail: null })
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
   * Gives up on a capture. One that any attempt routed to a table (collection_id is written only at "routed" while a
   * capture is processing, and kept across attempts) is not dropped: it is held in that table, the latest routed one,
   * with every field empty, `decision.unfilled: "extract_failed"` and the note the apps show over its empty fields
   * (UNREAD_NOTE), so Notifications shows it as "Add details" and the person can fill it in. Anything else is failed
   * with the reason.
   */
  async fail(id, attempts, reason) {
    const routed = sql`(${t.captures.collectionId} is not null)`;
    const [row] = await db
      .update(t.captures)
      .set({
        status: sql`case when ${routed} then 'needs_confirmation' else 'failed' end`,
        error: sql`case when ${routed} then ${UNREAD_NOTE} else ${reason} end`,
        entries: sql`case when ${routed} then '[]'::jsonb else ${t.captures.entries} end`,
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
    .catch((e: unknown) => console.warn(`capture ${id}: final view not published: ${failureCode(e)}`));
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
    .catch((e: unknown) => console.warn(`capture ${row.id}: transcript not saved early: ${failureCode(e)}`));
}

/**
 * Shows the step a capture is starting on (captures.stage and stage_detail, src/lib/ingest/stages.ts: transcribing,
 * understanding, filing or routed {table, app, …}, extracting, saving): published at once to live followers (the
 * events route), and written to the row for everyone else. `routed` also writes collection_id, the table the entry now
 * belongs to whatever happens next (a later failure, in this attempt or a retry, is held there, see pgCaptureStore.fail,
 * and the app's table shows it as a row being filled in); a retry that routes it again writes its own. The outcome's
 * write sets it for good (null when that attempt ended without a table). One UPDATE per step, fire-and-forget,
 * never on the critical path; the writes of one capture are chained, so a step never lands before the one it follows
 * (routed and saving can be a few ms apart).
 */
function stageWriter(row: JobRow) {
  let chain: Promise<unknown> = Promise.resolve();
  return (stage: t.CaptureStage, stageDetail: t.CaptureStageDetail | null) => {
    publishCapture(row.id, { type: "stage", stage, stageDetail });
    const routedTo = stage === "routed" ? stageDetail?.collectionId : undefined;
    chain = chain
      .then(() =>
        db
          .update(t.captures)
          .set({ stage, stageDetail, ...(routedTo ? { collectionId: routedTo } : {}) })
          .where(ownRow(row)),
      )
      .catch((e: unknown) => console.warn(`capture ${row.id}: stage ${stage} not saved: ${failureCode(e)}`));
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
    // A retry of a voice capture whose speech-to-text already answered (the transcript is saved on the row at once):
    // that transcript is reused, so a later step's failure does not cost the paid speech-to-text calls again.
    const heard = row.kind === "voice" && row.attempts > 1 ? row.transcript?.trim() || undefined : undefined;
    if (row.kind === "voice") {
      if (!row.mediaKey) throw new Error("voice capture has no stored audio");
      // A reused transcript needs no audio bytes (the pipeline only keeps the media key).
      const buffer = extra?.audio ?? (heard ? Buffer.alloc(0) : await getObjectBytes(row.mediaKey));
      audio = { buffer, mimeType: row.mediaKey.endsWith(".mp3") ? "audio/mpeg" : "audio/wav", mediaKey: row.mediaKey, uploaded: extra?.uploaded };
    }
    // `captureId`: the pipeline fills this row rather than inserting one.
    const input: CaptureInput = {
      tenantId: row.tenantId,
      kind: row.kind,
      text: row.kind === "text" ? row.transcript : undefined,
      heard,
      audio,
      appId: row.appId ?? undefined,
      recordId: row.recordId ?? undefined,
      mayChange: row.mayChange ?? false,
      captureId: row.id,
      // Dated from when it was made, not from this attempt (a resumed job, a retry, an entry sent late from the outbox).
      recordedAt: row.createdAt,
      queuedMs,
      // The request's own timings belong to the first attempt only (a retry or a resumed job has no request).
      receiveMs: row.attempts === 1 ? extra?.receiveMs : undefined,
      requestStartedAt: row.attempts === 1 ? extra?.startedAt : undefined,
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

type Global = { captureJobs?: ReturnType<typeof createCaptureJobs<CaptureJobExtra>>; captureSweep?: ReturnType<typeof setInterval> };
const g = globalThis as unknown as Global;

/**
 * This process's capture queue. CAPTURE_JOB_CONCURRENCY, CAPTURE_JOB_MAX_ATTEMPTS, CAPTURE_JOB_STALE_MS and
 * CAPTURE_JOB_RETRY_MS tune it (src/lib/ingest/jobs.ts lists what the queue does and does not survive).
 */
export function captureJobs() {
  return (g.captureJobs ??= createCaptureJobs<CaptureJobExtra>({
    store: pgCaptureStore,
    process: processCapture,
    ...captureJobSettings(),
  }));
}

/**
 * The queue's and the resume sweep's settings from the environment (defaults in brackets):
 *  - CAPTURE_JOB_CONCURRENCY [4]: jobs run at once in this process;
 *  - CAPTURE_JOB_MAX_ATTEMPTS [3]: attempts before a capture is failed (or held in its routed table);
 *  - CAPTURE_JOB_STALE_MS [180000]: a "processing" row untouched this long is picked up again by a sweep;
 *  - CAPTURE_JOB_RETRY_MS [2000]: the first retry's delay after a thrown attempt (doubles each time);
 *  - CAPTURE_JOB_SWEEP_MS [60000]: how often the sweep runs; CAPTURE_JOB_FIRST_SWEEP_MS [5000]: the first one after boot;
 *  - CAPTURE_JOB_SWEEP_LIMIT [100]: rows one sweep picks up at most (oldest first).
 * A value that is not a number of at least 1 keeps the default (envNum, src/lib/ingest/config.ts).
 */
export function captureJobSettings(e: Record<string, string | undefined> = process.env) {
  const num = (name: string, fallback: number) => envNum(name, fallback, 1, e);
  return {
    concurrency: num("CAPTURE_JOB_CONCURRENCY", DEFAULTS.concurrency),
    maxAttempts: num("CAPTURE_JOB_MAX_ATTEMPTS", DEFAULTS.maxAttempts),
    staleMs: num("CAPTURE_JOB_STALE_MS", DEFAULTS.staleMs),
    retryDelayMs: num("CAPTURE_JOB_RETRY_MS", DEFAULTS.retryDelayMs),
    sweepMs: num("CAPTURE_JOB_SWEEP_MS", SWEEP_DEFAULTS.sweepMs),
    firstSweepMs: num("CAPTURE_JOB_FIRST_SWEEP_MS", SWEEP_DEFAULTS.firstSweepMs),
    sweepLimit: Math.floor(num("CAPTURE_JOB_SWEEP_LIMIT", SWEEP_DEFAULTS.sweepLimit)),
  };
}

export const SWEEP_DEFAULTS = { sweepMs: 60_000, firstSweepMs: 5_000, sweepLimit: 100 } as const;

/**
 * Resumes abandoned captures shortly after boot (CAPTURE_JOB_FIRST_SWEEP_MS), then every CAPTURE_JOB_SWEEP_MS (a job
 * that hung, or one an instance that went away had claimed). Idempotent: a second call does nothing. Timers are
 * unref'd so they never keep a process alive.
 */
export function startCaptureSweeper() {
  if (g.captureSweep) return;
  const { sweepMs, firstSweepMs, sweepLimit } = captureJobSettings();
  const sweep = () =>
    captureJobs()
      .resume(sweepLimit)
      .then((n) => n > 0 && console.info(`capture jobs: resumed ${n} unfinished capture(s)`))
      .catch((e: unknown) => console.warn(`capture jobs: resume sweep failed: ${failureCode(e)}`));
  setTimeout(sweep, firstSweepMs).unref?.();
  g.captureSweep = setInterval(sweep, sweepMs);
  g.captureSweep.unref?.();
}

/**
 * A capture as the dock and the Notifications entry card show it (GET /api/captures/:id): the row, where it was filed, and for a
 * held capture the field definitions of every suggested table (`decision.suggestions` does not carry them, and "What
 * will be saved" shows them) and every open table of the person's apps (`places`), so the picker can save it into any
 * of them. Null when not found.
 */
export async function captureView(tenantId: string, id: string): Promise<CaptureView | null> {
  return withTenant(tenantId, async (tx) => {
    const [cap] = await tx.select().from(t.captures).where(and(eq(t.captures.tenantId, tenantId), eq(t.captures.id, id))).limit(1);
    if (!cap) return null;
    const processing = cap.status === "processing";
    const stage = processing ? readStage(cap.stage) : null;
    const stageDetail = processing && stage ? readStageDetail(cap.stageDetail) : null;
    const transcript = cap.transcript || null;
    // How it ended past its status (held-reason.ts captureOutcome): `changed`, `no_place`, … and the change itself.
    const outcome = captureOutcome(cap);
    const changed = changedEntry(cap);
    const suggested = ((cap.decision as { suggestions?: CaptureSuggestion[] }).suggestions ?? []).map((x) => x.collectionId);
    const ids = [...new Set([...(cap.collectionId ? [cap.collectionId] : []), ...suggested])];
    const fieldRows = ids.length ? await tx.select().from(t.fields).where(and(eq(t.fields.tenantId, tenantId), inArray(t.fields.collectionId, ids))).orderBy(asc(t.fields.position)) : [];
    const fieldsOf = (collectionId: string) => fieldRows.filter((f) => f.collectionId === collectionId);
    const held = cap.status === "needs_confirmation";
    const suggestionFields = held ? Object.fromEntries(suggested.map((c) => [c, fieldsOf(c)])) : undefined;
    // A held entry can be saved into any of the person's tables ("Another app…"), so it carries them all, but a locked
    // one: speech can't write it, and confirmCapture would refuse it.
    const places = held
      ? await tx
          .select({ collectionId: t.collections.id, label: t.collections.label, appId: t.apps.id, appName: t.apps.name, appSlug: t.apps.slug, appIcon: t.apps.icon, appIconColor: t.apps.iconColor })
          .from(t.collections)
          .innerJoin(t.apps, and(eq(t.collections.appId, t.apps.id), eq(t.apps.tenantId, tenantId)))
          .where(and(eq(t.collections.tenantId, tenantId), ne(t.collections.writePolicy, "locked")))
          .orderBy(desc(t.apps.createdAt), asc(t.collections.position))
      : undefined;
    if (!cap.collectionId) return { capture: { ...cap, entries: captureRowEntries(cap.entries) }, suggestionFields, places, stage, stageDetail, transcript, outcome, changed };
    const [col] = await tx
      .select({ id: t.collections.id, key: t.collections.key, label: t.collections.label, appSlug: t.apps.slug, appName: t.apps.name, appIcon: t.apps.icon, appIconColor: t.apps.iconColor })
      .from(t.collections)
      .innerJoin(t.apps, and(eq(t.collections.appId, t.apps.id), eq(t.apps.tenantId, tenantId)))
      .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, cap.collectionId)))
      .limit(1);
    if (!col) return { capture: { ...cap, entries: captureRowEntries(cap.entries) }, suggestionFields, places, stage, stageDetail, transcript, outcome, changed };
    const fields = fieldsOf(col.id);
    // A saved entry's place lives in its record only (src/lib/ingest/locate.ts): read from there, so a deleted entry
    // takes its place with it.
    const saved = cap.status === "saved" || cap.status === "confirmed";
    // Rows written before every writer dropped device places are read without them too.
    let capture = { ...cap, entries: captureRowEntries(cap.entries) };
    if (saved && cap.recordIds.length && wantsLocation(fields)) {
      const recs = await tx
        .select({ id: t.records.id, data: t.records.data })
        .from(t.records)
        .where(and(eq(t.records.tenantId, tenantId), inArray(t.records.id, cap.recordIds)));
      const byId = new Map(recs.map((r) => [r.id, r.data as Record<string, unknown>]));
      capture = { ...capture, entries: withRecordPlaces(fields, capture.entries, cap.recordIds.map((id) => byId.get(id) ?? null)) };
    }
    return { capture, collection: { ...col, fields }, suggestionFields, places, stage, stageDetail, transcript, outcome, changed };
  });
}

export type CaptureView = CaptureResult & {
  /** How it ended past its status, when that says more (held-reason.ts captureOutcome). Null otherwise. */
  outcome?: CaptureOutcome | null;
  /** The entry a spoken change made (`changed`) or proposed (`change_locked`): its values before and after. */
  changed?: ChangedEntry | null;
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
