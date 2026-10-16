// The capture queue's network (01-BACKEND-CONTRACT.md "Upload"): POST /api/capture with the session cookie, x-client
// and the idempotency key as x-capture-key (the server answers a resend of a stored entry before counting it against
// the rate limit), GET /api/captures/:id to poll, and the warm ping that keeps the upload's and speech-to-text's
// connections open while someone speaks. A thrown fetch is "no connection" to the queue; a 401 also ends the session,
// as every other API call does.
import { routes } from "@storelah/shared/api/routes";
import type { CaptureLook, UploadReply } from "@storelah/shared/capture/queue-core";
import type { OutboxItem } from "@storelah/shared/capture/outbox-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { API_URL, authHeaders, failureOf } from "@/lib/api/client";

export const CAPTURE_KEY_HEADER = "x-capture-key";

async function jsonOf(res: Response): Promise<UploadReply["json"]> {
  try {
    const body: unknown = await res.json();
    return body && typeof body === "object" ? (body as UploadReply["json"]) : null;
  } catch {
    return null;
  }
}

/**
 * A failed answer goes through the client's failureOf like every other call, so a 401 to the session cookie ends the
 * session (onAuthLost) here too. It reads a copy: the queue still classifies the answer itself, from its own body.
 */
async function authFailure(res: Response, headers: Headers): Promise<void> {
  await failureOf(res.clone(), headers.has("cookie"));
}

/** Sends one outbox entry. Typed entries go as JSON `{text, appId?, key}`. */
export async function uploadCapture(item: OutboxItem): Promise<UploadReply> {
  if (item.kind !== "text") {
    // Voice entries are recorded to a file and sent multipart by the recorder's path (T40b); none reach this one.
    return { status: 400, json: { error: "This recording can't be sent from this version of the app." } };
  }
  const headers = await authHeaders({ "content-type": "application/json", accept: "application/json" });
  headers.set(CAPTURE_KEY_HEADER, item.key);
  const res = await fetch(`${API_URL}${routes.capture()}`, {
    method: "POST",
    headers,
    credentials: "omit",
    body: JSON.stringify({ text: item.text ?? "", ...(item.appId ? { appId: item.appId } : {}), key: item.key }),
  });
  if (!res.ok) await authFailure(res, headers);
  return { status: res.status, json: await jsonOf(res), retryAfter: res.headers.get("retry-after") };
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
