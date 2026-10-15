import { after, NextResponse } from "next/server";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { captureJobs, pgCaptureStore } from "@/lib/ingest/capture-jobs";
import type { NewJob } from "@/lib/ingest/jobs";
import { audioMimeOf, extensionOf } from "@/lib/audio/formats";
import { prepareAudio, type PreparedAudio } from "@/lib/audio/transcode";
import { captureKey, putObject } from "@/lib/storage/s3";
import { currentUsage, withUsageRequest } from "@/lib/usage/context";
import { recordRequest } from "@/lib/usage/queue";

/** The request itself only stores the entry; processing runs in the background job (src/lib/ingest/jobs.ts). */
export const maxDuration = 60;

/** The browser's idempotency key: one per outbox item (src/lib/audio/outbox-core.ts). */
const KEY = /^[A-Za-z0-9_-]{8,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST multipart/form-data: audio=<blob> [appId] [key] [clientStopMs]
 *   audio: what the browser recorded, untouched (WebM/Opus, MP4/AAC or Ogg/Opus; WAV/MP3 from older outboxes and
 *   scripts). It is stored as it came, and re-encoded to Ogg/Opus for speech-to-text in parallel with storing it.
 *   clientStopMs: the browser's own time from the tap to send to the recording being ready to upload (timings.clientStop).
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
    let prepared: Promise<PreparedAudio> | undefined;
    const preTimings: Record<string, number> = {};
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      // The upload's body arriving (the handler starts on its headers): the part of the upload the server can see.
      preTimings.receive = Date.now() - started;
      const clientStop = Number(form.get("clientStopMs"));
      if (Number.isFinite(clientStop) && clientStop >= 0 && clientStop < 60_000) preTimings.clientStop = Math.round(clientStop);
      const file = form.get("audio");
      const clientKey = keyOf(form.get("key"));
      if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: "audio file missing" }, { status: 400 });
      // A retried upload of an entry already stored: acknowledge it again, store nothing.
      const seen = clientKey ? await pgCaptureStore.findByClientKey(tenantId, clientKey) : null;
      if (seen) return accepted(seen, false, ack);
      audio = Buffer.from(await file.arrayBuffer());
      // An untyped blob is taken for WAV, as the outbox stored entries before it kept the recorder's own format.
      const mime = audioMimeOf(file.type) ?? (file.type ? null : "audio/wav");
      if (!mime) return NextResponse.json({ error: `unsupported audio type ${file.type}` }, { status: 415 });
      const mediaKey = captureKey(tenantId, extensionOf(mime));
      // Re-encoding for speech-to-text starts now, alongside the store, so the job finds it (nearly) done.
      prepared = prepareAudio(audio, mime);
      prepared.catch(() => undefined); // the job reports the failure; never an unhandled rejection here
      // Stored before acknowledging: once the browser hears 202 it may drop its copy, so the audio must be durable.
      await putObject(mediaKey, audio, mime);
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
      const work = jobs.schedule(row, { audio, prepared, preTimings, usage, startedAt: started, acceptedAt: Date.now() });
      after(() => work);
    }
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
