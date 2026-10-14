import { after, NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { captureJobs, pgCaptureStore } from "@/lib/ingest/capture-jobs";
import type { NewJob } from "@/lib/ingest/jobs";
import { captureKey, putObject } from "@/lib/storage/s3";
import { currentUsage, withUsageRequest } from "@/lib/usage/context";
import { recordRequest } from "@/lib/usage/queue";

/** The request itself only stores the entry; processing runs in the background job (src/lib/ingest/jobs.ts). */
export const maxDuration = 60;

/** The browser's idempotency key: one per outbox item (src/lib/audio/outbox-core.ts). */
const KEY = /^[A-Za-z0-9_-]{8,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST multipart/form-data: audio=<wav blob> [appId] [key]
 * POST application/json: { text, appId?, key? }
 * -> 202 { captureId, status: "processing" } as soon as the entry is stored (audio in object storage, a `captures`
 *    row); 200 with the existing capture when `key` was accepted before (a retried upload). The result is read with
 *    GET /api/captures/:id; nothing here waits for transcription or filing, and closing the tab cannot stop it.
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  // Every model call of this capture (speech-to-text, decide, extract) is logged as data ingestion for this user;
  // the background job runs inside this same usage context (captured below and handed to it).
  return withUsageRequest({ flow: "ingest", userId, tenantId }, () => capture(req, tenantId, userId));
}

async function capture(req: Request, tenantId: string, userId: string): Promise<Response> {
  // Time to acknowledgement: handler entry (the upload has started arriving) to the 202.
  const started = Date.now();
  const usage = currentUsage();
  const jobs = captureJobs();
  const ack = (error: boolean) => recordRequest("ack.web_capture", Date.now() - started, { error, context: usage });
  try {
    const contentType = req.headers.get("content-type") ?? "";
    let job: NewJob;
    let audio: Buffer | undefined;
    let mimeType: "audio/wav" | "audio/mpeg" = "audio/wav";
    let uploaded: Promise<unknown> | undefined;
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("audio");
      const clientKey = keyOf(form.get("key"));
      if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: "audio file missing" }, { status: 400 });
      audio = Buffer.from(await file.arrayBuffer());
      mimeType = file.type === "audio/mpeg" ? "audio/mpeg" : "audio/wav";
      // A retried upload of an entry already accepted: acknowledge it again. Its first upload may have failed (that
      // request answered 500, which is why the browser retried), so the same bytes are stored again under the row's
      // key first; the browser drops its copy once it hears 200.
      const seen = clientKey ? await pgCaptureStore.findByClientKey(tenantId, clientKey) : null;
      if (seen) {
        if (seen.mediaKey) await putObject(seen.mediaKey, audio, mimeType);
        return accepted(seen, false, ack);
      }
      const mediaKey = captureKey(tenantId, mimeType === "audio/mpeg" ? "mp3" : "wav");
      // Stored before acknowledging (awaited below): once the browser hears 202 it may drop its copy, so the audio must
      // be durable. The upload runs while the row is accepted and the job starts transcribing from these bytes, so
      // speech-to-text does not wait for storage. A failed upload answers 500 and the browser retries with the same
      // key (stored again above); the job already running keeps the media key (pipeline.ts, CaptureInput.audio). A hard
      // crash before the upload lands leaves the row pointing at a missing object; the browser heard no answer, so its
      // retry (1 s, 2 s, 4 s … 60 s) stores the bytes again, normally long before the resume sweep reads them back
      // (CAPTURE_JOB_STALE_MS, 3 min). Only a phone that stays offline past that loses the entry.
      uploaded = putObject(mediaKey, audio, mimeType);
      uploaded.catch(() => {});
      job = { tenantId, userId, kind: "voice", mediaKey, transcript: "", appId: appIdOf(form.get("appId")), clientKey };
    } else {
      const body = (await req.json().catch(() => ({}))) as { text?: unknown; appId?: unknown; key?: unknown };
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text) return NextResponse.json({ error: "text missing" }, { status: 400 });
      job = { tenantId, userId, kind: "text", mediaKey: null, transcript: text, appId: appIdOf(body.appId), clientKey: keyOf(body.key) };
    }

    const { row, created } = await jobs.accept(job);
    if (created) {
      // Processing is the job queue's, not this request's: after() only lets a graceful shutdown (SIGTERM on a deploy)
      // wait for it. A crash instead leaves the row "processing", and the resume sweep picks it up.
      const work = jobs.schedule(row, { audio, uploaded, usage, startedAt: started, acceptedAt: Date.now() });
      after(() => work);
    } else if (audio && row.mediaKey && row.mediaKey !== job.mediaKey) {
      // Lost the insert race to another upload of the same entry (the retry above, arriving at the same time): the
      // row's audio is that request's, whose upload may still fail, so these bytes are stored under the row's key too.
      uploaded = putObject(row.mediaKey, audio, mimeType);
    }
    if (uploaded) await uploaded;
    return accepted(row, created, ack);
  } catch (e) {
    console.error(e);
    ack(true);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

function accepted(row: { id: string; status: string }, created: boolean, ack: (error: boolean) => void) {
  ack(false);
  return NextResponse.json({ captureId: row.id, status: row.status, duplicate: !created }, { status: created ? 202 : 200 });
}

const keyOf = (v: unknown) => (typeof v === "string" && KEY.test(v) ? v : null);
const appIdOf = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
