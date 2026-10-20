// Where the phone is, for an entry that went into a table that keeps a place (a `location` field: a Run's "Where", an
// expense's "Where"). Asked for only then (@storelah/shared/location shouldLocate), never for any other capture and never
// in the background: the first such capture asks for "when in use" permission (app.config.ts LOCATION_PURPOSE), and a
// refusal, no fix in time or no location services just leave the entry without a place; the capture itself was saved
// long before. The place's words come from the phone's own reverse geocoder (expo-location reverseGeocodeAsync, no paid
// service); without an answer the place reads as its coordinates.
import * as Location from "expo-location";

import { routes } from "@storelah/shared/api/routes";
import type { CaptureResponse } from "@storelah/shared/domain/dto";
import { LOCATE_WINDOW_MS, placeLabel, shouldLocate, type DevicePosition } from "@storelah/shared/location";

import { apiPost } from "@/lib/api/client";

/** How long a fix may take before the entry is left without one. */
const FIX_MS = 10_000;
/** A last known fix this recent is good enough (the phone was just used to record). */
const RECENT_MS = 60_000;
/** The oldest last known fix used when no fresh one comes in time (shouldLocate's window). */
const STALE_MS = LOCATE_WINDOW_MS;

/** `p`, or null once `ms` pass first; the timer is cleared either way. */
function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/**
 * Foreground permission, asked the first time (`ask`) and never again once refused: the system remembers the answer,
 * and Settings is where the person changes it.
 */
async function permitted(ask: boolean): Promise<boolean> {
  const now = await Location.getForegroundPermissionsAsync();
  if (now.granted) return true;
  if (!ask || now.status !== Location.PermissionStatus.UNDETERMINED) return false;
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

/** The place's words from the phone's reverse geocoder, or null (the caller then shows the coordinates). */
export async function reversePlace(lat: number, lng: number): Promise<string | null> {
  try {
    const [first] = (await within(Location.reverseGeocodeAsync({ latitude: lat, longitude: lng }), FIX_MS)) ?? [];
    return first ? placeLabel(first) : null;
  } catch {
    return null;
  }
}

/** Where the phone is now with its place's words, or null (no permission, no fix in time, location off). */
export async function phonePosition({ ask = true }: { ask?: boolean } = {}): Promise<DevicePosition | null> {
  try {
    if (!(await permitted(ask))) return null;
    // A fix from the last minute, else a fresh one; when none comes in time (indoors, or a simulator that only reports
    // a change), the last fix from the past 10 minutes, the window a capture is located in at all.
    const recent = (maxAge: number) => Location.getLastKnownPositionAsync({ maxAge }).catch(() => null);
    const fix =
      (await recent(RECENT_MS)) ??
      (await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), FIX_MS)) ??
      (await recent(STALE_MS));
    if (!fix) return null;
    const { latitude: lat, longitude: lng, accuracy } = fix.coords;
    return { lat, lng, accuracy: accuracy ?? undefined, label: await reversePlace(lat, lng) };
  } catch {
    return null;
  }
}

/** Captures already given a position (or refused one) since the app started: each is asked about once. */
const done = new Set<string>();

/** The person set, changed or cleared this capture's place: never ask for or attach the phone's position for it. */
export function skipLocate(captureId: string): void {
  done.add(captureId);
}

/**
 * Called when a capture settles (queue.ts): when its table keeps a place and an entry still lacks coordinates, sends the
 * phone's position to POST /api/captures/:id { action: "locate" }. True when an entry got a place (the caller refreshes).
 */
export async function locateCapture(
  captureId: string,
  view: CaptureResponse,
  createdAt: number,
  post: (path: string, body: unknown) => Promise<{ located?: number }> = apiPost,
): Promise<boolean> {
  // Only a saved entry: a held one is located once it is saved (it settles again then), never on the capture row.
  const status = view.capture.status as string;
  if (status !== "saved" && status !== "confirmed") return false;
  if (done.has(captureId)) return false;
  if (!shouldLocate(view.collection?.fields, view.capture.entries ?? [], createdAt, Date.now())) return false;
  done.add(captureId);
  const pos = await phonePosition();
  if (!pos) return false;
  try {
    const res = await post(routes.capture1(captureId), { action: "locate", location: pos });
    return (res?.located ?? 0) > 0;
  } catch {
    return false;
  }
}

/** Tests only: forget which captures were asked about. */
export const __resetLocated = () => done.clear();
