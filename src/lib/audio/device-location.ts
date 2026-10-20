// Where the browser is, for a capture filed into a table that keeps a place (a `location` field): asked for only then,
// never for any other capture (@storelah/shared/location shouldLocate). The browser shows its own permission prompt the
// first time; a refusal, a timeout or no geolocation at all just leaves the entry without a place. There is no
// geocoding service on the web, so the place reads as its coordinates unless the person said one.
import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { shouldLocate, type DevicePosition } from "@storelah/shared/location";
import { CAPTURE_CHANGED, type CaptureChangedDetail } from "@storelah/shared/capture/queue-core";

/** The browser's position, or null when it is refused, unavailable or takes over 10 s. */
export function browserPosition(): Promise<DevicePosition | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

/** Captures already given a position (or refused one) on this page: each is asked about once. */
const done = new Set<string>();

/** The person set, changed or cleared this capture's place: never ask for or attach the browser's position for it. */
export function skipLocate(captureId: string): void {
  done.add(captureId);
}

/**
 * Called when a capture settles (capture-queue.ts): when its table has a location field and an entry lacks coordinates,
 * sends the browser's position to POST /api/captures/:id { action: "locate" }, then refreshes the page's data.
 */
export async function attachBrowserLocation(captureId: string, view: CaptureResponse, createdAt: number): Promise<void> {
  // Only a saved entry: a held one is located once it is saved (it settles again then), never on the capture row.
  const status = view.capture.status as string;
  if (status !== "saved" && status !== "confirmed") return;
  if (done.has(captureId)) return;
  if (!shouldLocate(view.collection?.fields, view.capture.entries ?? [], createdAt, Date.now())) return;
  done.add(captureId);
  const pos = await browserPosition();
  if (!pos) return;
  const res = await fetch(`/api/captures/${captureId}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "locate", location: pos }),
  }).catch(() => null);
  const body = res?.ok ? ((await res.json().catch(() => null)) as { located?: number } | null) : null;
  if (body?.located) window.dispatchEvent(new CustomEvent<CaptureChangedDetail>(CAPTURE_CHANGED, { detail: { final: true } }));
}
