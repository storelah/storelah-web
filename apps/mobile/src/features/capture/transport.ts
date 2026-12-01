// The capture queue's network (01-BACKEND-CONTRACT.md "Upload"): POST /api/capture with the session cookie, x-client
// and the idempotency key as x-capture-key (the server answers a resend of a stored entry before counting it against
// the rate limit), GET /api/captures/:id to poll, and the warm ping that keeps the upload's and speech-to-text's
// connections open while someone speaks. A typed entry goes as JSON; a recording goes from its file as multipart
// (expo-file-system's uploadAsync, in a background session on iOS so leaving the app mid-upload does not cut it).
// A thrown request is "no connection" to the queue; a 401 also ends the session, as every other API call does.
// Every upload carries the phone's locale and time zone (x-locale, x-time-zone, from Intl): the tenant's first capture
// adopts them as its currency, time zone and locale. It also says which capture endings this build shows
// (x-capture-version, contracts.ts CAPTURE_VERSION): a spoken change the dock mic hears is made only for a build that
// shows it with Undo.
import * as FileSystem from "expo-file-system/legacy";
import * as Network from "expo-network";

import { CAPTURE_VERSION, CAPTURE_VERSION_HEADER } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import { localeHeaders } from "@storelah/shared/capture/locale";
import type { CaptureLook, UploadReply } from "@storelah/shared/capture/queue-core";
import { recordedAt, type OutboxItem } from "@storelah/shared/capture/outbox-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { API_URL, authHeaders, failureOf } from "@/lib/api/client";

import { releaseUploadCopy } from "./outbox-store";

export const CAPTURE_KEY_HEADER = "x-capture-key";

async function jsonOf(res: Response): Promise<UploadReply["json"]> {
  try {
    const body: unknown = await res.json();
    return body && typeof body === "object" ? (body as UploadReply["json"]) : null;
  } catch {
    return null;
  }
}

function parseJson(text: string): UploadReply["json"] {
  try {
    const body: unknown = JSON.parse(text);
    return body && typeof body === "object" ? (body as UploadReply["json"]) : null;
  } catch {
    return null;
  }
}

/**
 * A failed answer goes through the client's failureOf like every other call, so a 401 to the session cookie ends the
 * session (onAuthLost) here too. It reads a copy: the queue still classifies the answer itself, from its own body.
 */
async function authFailure(res: Pick<Response, "status" | "headers" | "text">, headers: Headers): Promise<void> {
  await failureOf(res, headers.has("cookie"));
}

/** What the queue makes of a recording whose file is gone: rejected (shown once, then dropped), never retried. */
export const MISSING_RECORDING: UploadReply = {
  status: 410,
  json: { error: "This recording is no longer on this phone." },
};

/**
 * Sends one outbox entry: typed entries as JSON `{text, appId?, recordId?, key, recordedAt}`, recordings as multipart from their
 * file. `recordedAt` (when it was made) dates the entry on the server, however late it is sent.
 */
export async function uploadCapture(item: OutboxItem): Promise<UploadReply> {
  return item.kind === "voice" ? uploadRecording(item) : uploadText(item);
}

async function uploadText(item: OutboxItem): Promise<UploadReply> {
  const headers = await authHeaders({
    "content-type": "application/json",
    accept: "application/json",
    ...localeHeaders(),
  });
  headers.set(CAPTURE_KEY_HEADER, item.key);
  headers.set(CAPTURE_VERSION_HEADER, String(CAPTURE_VERSION));
  const res = await fetch(`${API_URL}${routes.capture()}`, {
    method: "POST",
    headers,
    credentials: "omit",
    // recordedAt: when it was typed, so a late upload is dated when it was made and never tagged with where the phone
    // is by then (locate.ts).
    body: JSON.stringify({
      text: item.text ?? "",
      ...(item.appId ? { appId: item.appId } : {}),
      ...(item.recordId ? { recordId: item.recordId } : {}),
      key: item.key,
      recordedAt: recordedAt(item),
    }),
  });
  if (!res.ok) await authFailure(res.clone(), headers);
  return { status: res.status, json: await jsonOf(res), retryAfter: res.headers.get("retry-after") };
}

/** Whether the phone knows it has no connection (unknown counts as connected: the upload finds out). */
async function knownOffline(): Promise<boolean> {
  const net = await Network.getNetworkStateAsync().catch(() => null);
  return net?.isConnected === false || net?.isInternetReachable === false;
}

/**
 * POST multipart: `audio` (the WAV file), `key`, `appId`, `recordId` and `recordedAt` fields, with the cookie, x-client and x-capture-key
 * headers. Offline it answers "no connection" without starting: a background session would otherwise wait for the
 * network silently, and the card could not say it is waiting for one.
 */
async function uploadRecording(item: OutboxItem): Promise<UploadReply> {
  const uri = item.audioUri;
  const info = uri ? await FileSystem.getInfoAsync(uri).catch(() => null) : null;
  if (!uri || !info?.exists) return MISSING_RECORDING;
  if (await knownOffline()) return { status: 0, json: null };

  const headers = await authHeaders({ accept: "application/json", ...localeHeaders() });
  headers.set(CAPTURE_KEY_HEADER, item.key);
  headers.set(CAPTURE_VERSION_HEADER, String(CAPTURE_VERSION));
  const at = recordedAt(item);
  const plain: Record<string, string> = {};
  headers.forEach((value, name) => (plain[name] = value));
  // On iOS the multipart body is written whole to Caches/uploads/ and left there: it goes once the request settles.
  const res = await FileSystem.uploadAsync(`${API_URL}${routes.capture()}`, uri, {
    httpMethod: "POST",
    uploadType: FileSystem.FileSystemUploadType.MULTIPART,
    fieldName: "audio",
    mimeType: item.mime ?? "audio/wav",
    parameters: {
      key: item.key,
      ...(item.appId ? { appId: item.appId } : {}),
      ...(item.recordId ? { recordId: item.recordId } : {}),
      ...(at ? { recordedAt: at } : {}),
    },
    headers: plain,
    sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
  }).finally(() => releaseUploadCopy(uri));
  const resHeaders = new Headers(res.headers);
  if (res.status >= 400) {
    await authFailure({ status: res.status, headers: resHeaders, text: async () => res.body }, headers);
  }
  return { status: res.status, json: parseJson(res.body), retryAfter: resHeaders.get("retry-after") };
}

/** Reads one capture (the poll). */
export async function getCapture(captureId: string): Promise<CaptureLook> {
  const headers = await authHeaders({ accept: "application/json", "cache-control": "no-cache" });
  const res = await fetch(`${API_URL}${routes.capture1(captureId)}`, { headers, credentials: "omit" });
  if (!res.ok) await authFailure(res, headers);
  return { status: res.status, view: res.ok ? ((await res.json()) as CaptureResponse) : null };
}

/** POST /api/capture/warm, best effort: a failed ping changes nothing. */
export function warmCapture(): void {
  void (async () => {
    const headers = await authHeaders();
    await fetch(`${API_URL}${routes.captureWarm()}`, { method: "POST", headers, credentials: "omit" });
  })().catch(() => {});
}
