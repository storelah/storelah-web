/**
 * The server's capture jobs: the Postgres store and the processing step behind src/lib/ingest/jobs.ts, one queue per
 * process (kept on globalThis so a dev hot reload does not start a second one), and the resume sweep started from
 * src/instrumentation.ts.
 *
 * Processing calls the pipeline's `runCapture` with the accepted row's id (`captureId`): the pipeline writes its
 * outcome into that row (instead of inserting one), so the browser's capture id and the Logs page see one entry.
 */
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { runCapture, type CaptureInput, type CaptureResult, type CaptureSuggestion } from "@/lib/ai/pipeline";
import { db, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { getObjectBytes } from "@/lib/storage/s3";
import { withUsageContext, type UsageContext } from "@/lib/usage/context";
import { recordRequest, recordStep } from "@/lib/usage/queue";
import type { CaptureIntent } from "./intent";
import { readStage, readStageDetail } from "./stages";
import { createCaptureJobs, DEFAULTS, forceIngest, type CaptureStore, type ForceIngestOutcome, type ForceIngestStore, type JobRow, type NewJob } from "./jobs";

/** What the route hands a fresh job: the bytes it already has, who it is for, and when the request started. */
export type CaptureJobExtra = { audio?: Buffer; usage?: UsageContext; startedAt?: number };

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
      .set({ attempts: sql`${t.captures.attempts} + 1`, updatedAt: sql`now()` })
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
  async fail(id, attempts, reason) {
    await db
      .update(t.captures)
      .set({ status: "failed", error: reason, updatedAt: sql`now()` })
      .where(and(eq(t.captures.id, id), eq(t.captures.status, "processing"), eq(t.captures.attempts, attempts)));
  },
};

/** A capture's stage timings (captures.timings) as latency steps, so the dashboard shows where one ingestion's time goes. */
const STAGES = [
  ["listCollections", "capture.list_collections"],
  ["transcribe", "capture.transcribe"],
  ["storage", "capture.storage"],
  ["parse", "capture.parse"],
  ["decide", "capture.decide"],
  ["extract", "capture.extract"],
  ["extractWait", "capture.extract_wait"],
] as const;

/** Shows the transcript on the row as soon as speech-to-text returns it, so a poll can show what was heard. */
function saveTranscript(row: JobRow, text: string) {
  void withTenant(row.tenantId, (tx) =>
    tx
      .update(t.captures)
      .set({ transcript: text })
      .where(and(eq(t.captures.id, row.id), eq(t.captures.status, "processing"))),
  ).catch((e: Error) => console.warn(`capture ${row.id}: transcript not saved early: ${e.message}`));
}

/**
 * Shows the step a capture is starting on the row (captures.stage and stage_detail, src/lib/ingest/stages.ts:
 * transcribing, understanding, filing {table, app}, extracting, saving, handing_off), so a poll can show what is
 * happening now. One UPDATE by primary key per step, guarded on "processing" so a late write never touches a finished
 * row; fire-and-forget, never on the critical path. The writes of one capture are chained, so a step never lands
 * before the one it follows (filing and saving can be a few ms apart).
 */
function stageWriter(row: JobRow) {
  let chain: Promise<unknown> = Promise.resolve();
  return (stage: t.CaptureStage, stageDetail: t.CaptureStageDetail | null) => {
    chain = chain
      .then(() =>
        withTenant(row.tenantId, (tx) =>
          tx
            .update(t.captures)
            .set({ stage, stageDetail })
            .where(and(eq(t.captures.id, row.id), eq(t.captures.status, "processing"))),
        ),
      )
      .catch((e: Error) => console.warn(`capture ${row.id}: stage ${stage} not saved: ${e.message}`));
  };
}

/**
 * Shows the intent on the row as soon as Jev answers (before the entry is built or extracted), so a poll can open the
 * voice reply at once. The row's decision is still empty while processing; the pipeline writes the full one at the end.
 * Resolves once written (never rejects).
 */
function saveIntent(row: JobRow, intent: CaptureIntent): Promise<boolean> {
  return withTenant(row.tenantId, (tx) =>
    tx
      .update(t.captures)
      .set({ decision: { intent } })
      .where(and(eq(t.captures.id, row.id), eq(t.captures.status, "processing"))),
  ).then(
    () => true,
    (e: Error) => {
      console.warn(`capture ${row.id}: intent not saved early: ${e.message}`);
      return false;
    },
  );
}

/** One attempt: the audio (from the request, else from storage), the pipeline, the outcome on the row, the timings. */
export async function processCapture(row: JobRow, extra: CaptureJobExtra | undefined): Promise<void> {
  const usage: UsageContext = extra?.usage ?? { requestId: randomUUID(), userId: row.userId, tenantId: row.tenantId, flow: "ingest" };
  // A resumed job has no request start; its end-to-end time is measured from this attempt.
  const started = extra?.startedAt ?? Date.now();
  const kind = row.kind === "voice" ? "ingest.web_voice" : "ingest.web_text";
  await withUsageContext(usage, async () => {
    let audio: CaptureInput["audio"];
    if (row.kind === "voice") {
      if (!row.mediaKey) throw new Error("voice capture has no stored audio");
      const buffer = extra?.audio ?? (await getObjectBytes(row.mediaKey));
      audio = { buffer, mimeType: row.mediaKey.endsWith(".mp3") ? "audio/mpeg" : "audio/wav", mediaKey: row.mediaKey };
    }
    // `captureId`: the pipeline fills this row rather than inserting one.
    const input: CaptureInput = {
      tenantId: row.tenantId,
      kind: row.kind,
      text: row.kind === "text" ? row.transcript : undefined,
      audio,
      appId: row.appId ?? undefined,
      captureId: row.id,
      onTranscript: (text) => saveTranscript(row, text),
      onStageStart: stageWriter(row),
      // handoff.web: capture accepted → the hand-off visible on the row (what the dock waits for before opening the voice reply).
      onIntent: (intent) => {
        void saveIntent(row, intent).then((ok) => {
          if (intent.handoff) recordRequest("handoff.web", Date.now() - started, { error: !ok, context: usage });
        });
      },
    };
    let result: CaptureResult;
    try {
      result = await runCapture(input);
    } catch (e) {
      recordRequest(kind, Date.now() - started, { error: true, context: usage });
      throw e;
    }
    const capture = result.capture;
    // A capture that saved nothing ("failed": nothing heard, no match, nothing valid) counts as an error. A handed-off
    // capture is not an ingestion (it is timed as handoff.web).
    if (capture.status !== "handed_off") recordRequest(kind, Date.now() - started, { error: capture.status === "failed", context: usage });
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
 * held capture the field definitions of every suggested table (`decision.suggestions` does not carry them), so the
 * confirm card can switch tables in one tap. Null when not found.
 */
export async function captureView(tenantId: string, id: string): Promise<CaptureView | null> {
  return withTenant(tenantId, async (tx) => {
    const [cap] = await tx.select().from(t.captures).where(eq(t.captures.id, id)).limit(1);
    if (!cap) return null;
    const intent = intentOf(cap.decision);
    const processing = cap.status === "processing";
    const stage = processing ? readStage(cap.stage) : null;
    const stageDetail = processing && stage ? readStageDetail(cap.stageDetail) : null;
    const transcript = cap.transcript || null;
    const suggested = ((cap.decision as { suggestions?: CaptureSuggestion[] }).suggestions ?? []).map((x) => x.collectionId);
    const ids = [...new Set([...(cap.collectionId ? [cap.collectionId] : []), ...suggested])];
    const fieldRows = ids.length ? await tx.select().from(t.fields).where(inArray(t.fields.collectionId, ids)).orderBy(asc(t.fields.position)) : [];
    const fieldsOf = (collectionId: string) => fieldRows.filter((f) => f.collectionId === collectionId);
    const suggestionFields = cap.status === "needs_confirmation" ? Object.fromEntries(suggested.map((c) => [c, fieldsOf(c)])) : undefined;
    if (!cap.collectionId) return { capture: cap, suggestionFields, intent, stage, stageDetail, transcript };
    const [col] = await tx
      .select({ id: t.collections.id, key: t.collections.key, label: t.collections.label, appSlug: t.apps.slug, appName: t.apps.name })
      .from(t.collections)
      .innerJoin(t.apps, eq(t.collections.appId, t.apps.id))
      .where(eq(t.collections.id, cap.collectionId))
      .limit(1);
    if (!col) return { capture: cap, suggestionFields, intent, stage, stageDetail, transcript };
    return { capture: cap, collection: { ...col, fields: fieldsOf(col.id) }, suggestionFields, intent, stage, stageDetail, transcript };
  });
}

export type CaptureView = CaptureResult & {
  /** collectionId -> its fields, for each of a held capture's suggested tables. */
  suggestionFields?: Record<string, t.Field[]>;
  /** `decision.intent`: what the person was doing and whether the voice agent replies (null until Jev has answered). */
  intent: CaptureIntent | null;
  /**
   * The step a "processing" capture is on now (captures.stage, src/lib/ingest/stages.ts): transcribing, understanding,
   * filing, extracting, saving or handing_off; null before the first step and once it is final.
   */
  stage: t.CaptureStage | null;
  /** What that step works on: the table and app from filing on ({ table: "Expenses", app: "Money" }); else null. */
  stageDetail: t.CaptureStageDetail | null;
  /** What was heard, as soon as speech-to-text returned it (the typed text for a typed entry); null before. */
  transcript: string | null;
};

const intentOf = (decision: unknown): CaptureIntent | null => {
  const i = (decision as { intent?: CaptureIntent } | null)?.intent;
  return i && typeof i === "object" && typeof i.choice === "string" ? i : null;
};

const pgForceIngestStore: ForceIngestStore = {
  async status(tenantId, id) {
    const [row] = await withTenant(tenantId, (tx) => tx.select({ status: t.captures.status }).from(t.captures).where(eq(t.captures.id, id)).limit(1));
    return row?.status ?? null;
  },
  async claimHandedOff(tenantId, id) {
    const [row] = await withTenant(tenantId, (tx) =>
      tx
        .update(t.captures)
        .set({ status: "processing", updatedAt: sql`now()` })
        .where(and(eq(t.captures.id, id), eq(t.captures.status, "handed_off")))
        .returning(jobColumns),
    );
    return row ? asJob(row) : null;
  },
  async releaseHandedOff(tenantId, id) {
    await withTenant(tenantId, (tx) =>
      tx
        .update(t.captures)
        .set({ status: "handed_off", updatedAt: sql`now()` })
        .where(and(eq(t.captures.id, id), eq(t.captures.status, "processing"))),
    );
  },
};

/**
 * POST /api/captures/:id { action: "ingest" }: a handed-off capture saved as an entry after all. The pipeline runs in
 * the request (the transcript is known, so it is the fast path, ~0.5–2 s) inside the caller's usage context.
 */
export function forceIngestCapture(tenantId: string, id: string): Promise<ForceIngestOutcome> {
  return forceIngest(pgForceIngestStore, tenantId, id, async (row) => {
    await runCapture({
      tenantId: row.tenantId,
      kind: row.kind,
      text: row.transcript,
      mediaKey: row.mediaKey,
      appId: row.appId ?? undefined,
      captureId: row.id,
      ignoreIntent: true,
    });
  });
}
