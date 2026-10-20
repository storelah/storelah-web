/**
 * Plain words for a microphone that would not open. getUserMedia (and LiveKit, which calls it) rejects with a
 * DOMException whose message is the browser's own text ("Permission denied", "Not supported", Safari's long sentence),
 * which is not fit to show: the error's name says what went wrong, and this turns it into a sentence for the person.
 */

/** Why the microphone could not open, keyed by the DOMException name (old Chrome names included). */
const BY_NAME: Record<string, string> = {
  NotAllowedError: "Microphone access is blocked. Allow it in your browser and try again.",
  PermissionDeniedError: "Microphone access is blocked. Allow it in your browser and try again.",
  SecurityError: "Microphone access is blocked. Allow it in your browser and try again.",
  NotFoundError: "No microphone found.",
  DevicesNotFoundError: "No microphone found.",
  OverconstrainedError: "No microphone found.",
  NotReadableError: "The microphone is busy in another app. Close it and try again.",
  TrackStartError: "The microphone is busy in another app. Close it and try again.",
  AbortError: "The microphone could not start. Try again.",
  NotSupportedError: "This browser can't use the microphone.",
};

/** A sentence to show for a microphone error, or null when `e` is not one (a network or server error, say). */
export function micProblem(e: unknown): string | null {
  const name = typeof e === "object" && e !== null && "name" in e ? String((e as { name: unknown }).name) : "";
  return BY_NAME[name] ?? null;
}

/** Shown when the microphone failed for a reason the browser did not name (no mediaDevices on this page, say). */
export const MIC_UNAVAILABLE = "Can't use the microphone here.";
