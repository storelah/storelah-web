import { after, NextResponse } from "next/server";
import { captureVersionOf, CHANGES_SINCE, CLIENT_HEADER } from "@storelah/shared/api/contracts";
import { foreignOwner, OTHER_ACCOUNT_MESSAGE, OWNER_HEADER } from "@storelah/shared/capture/outbox-core";
import { guardApi, requireAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { captureJobs, pgCaptureStore } from "@/lib/ingest/capture-jobs";
import type { JobRow, NewJob } from "@/lib/ingest/jobs";
import { failureCode } from "@/lib/ingest/capture-log";
import { adoptDeviceLocale, deviceLocaleOf } from "@/lib/ingest/locale";
import { checkAudio, MAX_JSON_BYTES, MAX_TEXT_CHARS, MAX_UPLOAD_BYTES, readCapped, recordedAtOf, TEXT_TOO_LONG } from "@/lib/ingest/upload";
import { rateLimit } from "@/lib/rate-limit";
import { recordedAtForLocate } from "@/lib/route-checks";
import { captureKey, putObject } from "@/lib/storage/s3";
import { currentUsage, withUsageRequest } from "@/lib/usage/context";
import { ackKind } from "@/lib/usage/latency";
import { recordRequest } from "@/lib/usage/queue";

/** The request itself only stores the entry; processing runs in the background job (src/lib/ingest/jobs.ts). */
export const maxDuration = 60;

/** The browser's idempotency key: one per outbox item (src/lib/audio/outbox-core.ts). */
const KEY = /^[A-Za-z0-9_-]{8,64}$/;
/** The same key as a header, read before the rate limit (the body is read only after it). */
const CAPTURE_KEY_HEADER = "x-capture-key";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST multipart/form-data: audio=<wav or mp3, at most 4 MB and 125 s> [appId] [recordId] [key] [recordedAt] [locale] [timeZone]
 * POST application/json: { text (at most 2,000 characters), appId?, recordId?, key?, recordedAt?, locale?, timeZone? }
 *   `recordId`: the entry the capture changes (a preview's "Change by voice"); the pipeline changes its values and adds
 *   nothing, and fails in words when the entry is not the person's (pipeline.ts changeEntry). Counted as any capture.
 *   `recordedAt` (ISO 8601): when the entry was made; the capture is dated from it (src/lib/ingest/upload.ts recordedAtOf),
 *   and, clamped, it is stored as captures.recorded_at for the locate window only (src/lib/route-checks.ts recordedAtForLocate).
 *   `x-capture-version` (contracts.ts CAPTURE_VERSION_HEADER): a build from CHANGES_SINCE on shows a spoken change with
 *   Undo, so a change the dock mic hears is made for it; for any other client the mic only adds (EDIT_REFUSED).
 *   The device's locale (BCP 47) and time zone (IANA) come as the x-locale and x-time-zone headers (or the body fields
 *   of those names); the first capture of a tenant that never had a profile adopts them (src/lib/ingest/locale.ts).
 * -> 413 / 415 / 400 for an entry it will never take (too large or long, not audio, empty); 429 with Retry-After past
 *    the per-user limits (src/lib/rate-limit.ts). Limits and format checks: src/lib/ingest/upload.ts.
 * -> 202 { captureId, status: "processing" } as soon as the entry is stored (audio in object storage, a `captures`
 *    row); 200 with the existing capture when `key` was accepted before (a retried upload). The result is read with
 *    GET /api/captures/:id; nothing here waits for transcription or filing, and closing the tab cannot stop it.
 */
export async function POST(req: Request) {
  // This route is outside the proxy's matcher (src/proxy.ts), so guardApi gets the request to judge its real method.
  const denied = await guardApi(req);
  if (denied) return denied;
  const [{ userId }, tenantId] = await Promise.all([requireAccess(), currentTenantId()]);
  // An entry from this browser's outbox made by another account (signed out since, or its session ended): never stored
  // as this user's. 403 keeps it in the outbox for its owner's next sign-in (outbox-core classify). The service worker
  // sends with whatever cookie the browser holds, so this is the check that holds it too.
  if (foreignOwner(req.headers.get(OWNER_HEADER), userId)) return NextResponse.json({ error: OTHER_ACCOUNT_MESSAGE }, { status: 403 });
  // A resend of an entry already stored (its answer was lost, or it failed after the row was written) is not counted:
  // it creates nothing and calls no model, so it must not use up the allowance. The outbox sends its key in this header
  // as well as in the body. A typed entry is answered here; a recording goes on to capture(), which stores its bytes
  // again under the row's key, since the first upload may be the reason the browser is resending.
  const resentKey = keyOf(req.headers.get(CAPTURE_KEY_HEADER));
  const resent = resentKey ? await pgCaptureStore.findByClientKey(tenantId, resentKey) : null;
  if (resent && !(resent.mediaKey && isMultipart(req))) return accepted(resent, false, () => {});
  if (!resent) {
    // Counted before the body is read (the proxy does not run here, so nothing has buffered it yet): a refused request
    // costs no upload buffering, storage or model call. The outbox keeps a refused entry and sends it again after
    // Retry-After (src/lib/audio/outbox-core.ts).
    const limited = await rateLimit("capture", userId);
    if (limited) return limited;
  }
  // Every model call of this capture (speech-to-text, decide, extract) is logged as data ingestion for this user;
  // the background job runs inside this same usage context (captured below and handed to it).
  return withUsageRequest({ flow: "ingest", userId, tenantId }, () => capture(req, tenantId, userId, resent));
}

/**
 * Stores one entry. `resent` is the stored recording the request's x-capture-key header names: the request was not
 * counted against the rate limit, so it may only store these bytes again under that row's key, never create an entry.
 */
async function capture(req: Request, tenantId: string, userId: string, resent: JobRow | null): Promise<Response> {
  // Time to acknowledgement: handler entry (the upload has started arriving) to the 202.
  const started = Date.now();
  const usage = currentUsage();
  const jobs = captureJobs();
  // Timed per client (the Expo app sends x-client: ios | android); anything else counts as web.
  const kind = ackKind(req.headers.get(CLIENT_HEADER));
  const ack = (error: boolean) => recordRequest(kind, Date.now() - started, { error, context: usage });
  try {
    let job: NewJob;
    let audio: Buffer | undefined;
    let mimeType: "audio/wav" | "audio/mpeg" = "audio/wav";
    let uploaded: Promise<unknown> | undefined;
    let receiveMs: number | undefined;
    let device: { locale?: unknown; timeZone?: unknown };
    // A build that shows a spoken change with its Undo (x-capture-version): the dock mic's change is made for it only.
    const mayChange = captureVersionOf(req.headers) >= CHANGES_SINCE;
    if (isMultipart(req)) {
      // Read with a byte cap before parsing, so an oversized upload is refused without being buffered whole.
      const raw = await readCapped(req, MAX_UPLOAD_BYTES);
      if (!raw) return refuse(413, TOO_LARGE, ack);
      // The upload's body in hand (the handler starts on its headers): the part of the upload the server can see.
      receiveMs = Date.now() - started;
      const form = await new Response(raw, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData().catch(() => null);
      const file = form?.get("audio");
      if (!form || !(file instanceof Blob) || file.size === 0) return refuse(400, "audio file missing", ack);
      if (file.size > MAX_UPLOAD_BYTES) return refuse(413, TOO_LARGE, ack);
      const clientKey = keyOf(form.get("key"));
      device = deviceLocaleOf(req.headers, { locale: form.get("locale"), timeZone: form.get("timeZone") });
      audio = Buffer.from(await file.arrayBuffer());
      // The format comes from the bytes, never from the browser's MIME type; the length from parsing them whole.
      const check = checkAudio(audio);
      if (!check.ok) return refuse(check.status, check.error, ack);
      mimeType = check.mime;
      // A retried upload of an entry already accepted: acknowledge it again. Its first upload may have failed (that
      // request answered 500, which is why the browser retried), so the same bytes are stored again under the row's
      // key first; the browser drops its copy once it hears 200. An uncounted resend (`resent`) only ever lands here.
      const seen = resent ?? (clientKey ? await pgCaptureStore.findByClientKey(tenantId, clientKey) : null);
      if (seen) {
        if (seen.mediaKey) await putObject(seen.mediaKey, audio, mimeType);
        return accepted(seen, false, ack);
      }
      const mediaKey = captureKey(tenantId, check.format);
      // Stored before acknowledging (awaited below): once the browser hears 202 it may drop its copy, so the audio must
      // be durable. The upload runs while the row is accepted and the job starts transcribing from these bytes, so
      // speech-to-text does not wait for storage. A failed upload answers 500 and the browser retries with the same
      // key (stored again above); the job already running keeps the media key (pipeline.ts, CaptureInput.audio). A hard
      // crash before the upload lands leaves the row pointing at a missing object; the browser heard no answer, so its
      // retry (1 s, 2 s, 4 s … 60 s) stores the bytes again, normally long before the resume sweep reads them back
      // (CAPTURE_JOB_STALE_MS, 3 min). Only a phone that stays offline past that loses the entry.
      uploaded = putObject(mediaKey, audio, mimeType);
      uploaded.catch(() => {});
      // recordedAt dates the entry (createdAt) and, kept apart and clamped, judges whether the device's place still
      // describes it (recordedAt, src/lib/ingest/locate.ts).
      const at = form.get("recordedAt");
      job = { tenantId, userId, kind: "voice", mediaKey, transcript: "", appId: appIdOf(form.get("appId")), recordId: appIdOf(form.get("recordId")), mayChange, clientKey, createdAt: recordedAtOf(at), recordedAt: recordedAtForLocate(at) };
    } else {
      const raw = await readCapped(req, MAX_JSON_BYTES);
      if (!raw) return refuse(413, TEXT_TOO_LONG, ack);
      const body = parseJson(raw);
      const text = typeof body?.text === "string" ? body.text.trim() : "";
      if (!text) return refuse(400, "text missing", ack);
      if (text.length > MAX_TEXT_CHARS) return refuse(413, TEXT_TOO_LONG, ack);
      device = deviceLocaleOf(req.headers, body);
      job = { tenantId, userId, kind: "text", mediaKey: null, transcript: text, appId: appIdOf(body?.appId), recordId: appIdOf(body?.recordId), mayChange, clientKey: keyOf(body?.key), createdAt: recordedAtOf(body?.recordedAt), recordedAt: recordedAtForLocate(body?.recordedAt) };
    }

    // In parallel with accepting the row; a no-op (no query) once the tenant's profile is known. Awaited before the job
    // is scheduled so the first capture already reads in the device's currency. Its time zone is stored for later;
    // entry dates resolve in ENTRY_TZ (src/lib/ingest/record.ts).
    const adopting = adoptDeviceLocale(tenantId, device);
    const { row, created } = await jobs.accept(job);
    await adopting;
    if (created) {
      // Processing is the job queue's, not this request's: after() only lets a graceful shutdown (SIGTERM on a deploy)
      // wait for it. A crash instead leaves the row "processing", and the resume sweep picks it up.
      const work = jobs.schedule(row, { audio, uploaded, usage, startedAt: started, acceptedAt: Date.now(), receiveMs });
      after(() => work);
    } else if (audio && row.mediaKey && row.mediaKey !== job.mediaKey) {
      // Lost the insert race to another upload of the same entry (the retry above, arriving at the same time): the
      // row's audio is that request's, whose upload may still fail, so these bytes are stored under the row's key too.
      uploaded = putObject(row.mediaKey, audio, mimeType);
    }
    if (uploaded) await uploaded;
    return accepted(row, created, ack);
  } catch (e) {
    console.error(`[capture] could not accept an entry: ${failureCode(e)}`);
    ack(true);
    // Never the raw error (it can name storage or database internals); the outbox sends the entry again.
    return NextResponse.json({ error: "Could not take that entry yet. It will be sent again." }, { status: 500 });
  }
}

const TOO_LARGE = "That recording is too large.";

/** A refused entry, for the person's own reason (400 / 413 / 415): the outbox drops it (src/lib/audio/outbox-core.ts). */
function refuse(status: 400 | 413 | 415, error: string, ack: (error: boolean) => void) {
  ack(true);
  return NextResponse.json({ error }, { status });
}

function parseJson(raw: Uint8Array): { text?: unknown; appId?: unknown; recordId?: unknown; key?: unknown; recordedAt?: unknown; locale?: unknown; timeZone?: unknown } | null {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(raw));
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

function accepted(row: { id: string; status: string }, created: boolean, ack: (error: boolean) => void) {
  ack(false);
  return NextResponse.json({ captureId: row.id, status: row.status, duplicate: !created }, { status: created ? 202 : 200 });
}

const isMultipart = (req: Request) => (req.headers.get("content-type") ?? "").includes("multipart/form-data");
const keyOf = (v: unknown) => (typeof v === "string" && KEY.test(v) ? v : null);
/** A UUID sent in the body (an app's or an entry's id), else null. */
const appIdOf = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);

