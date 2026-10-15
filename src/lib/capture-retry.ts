/**
 * A voice capture whose speech-to-text (Microsoft, the only one) did not answer: it ends "failed" with this error and
 * `decision.retry = "stt"`, its audio kept in storage, and the card offers one tap to try again
 * (POST /api/captures/:id { action: "retry" }, which runs it again from the stored audio, Microsoft again).
 * Shared by the server (the pipeline, the retry) and the browser (the card).
 */
export const STT_RETRY_ERROR = "Couldn't hear that, try again.";

/** True for a failed capture that can be tried again from its stored audio. */
export function canRetryStt(capture: { status: string; kind?: string; mediaKey?: string | null; decision?: unknown }): boolean {
  return capture.status === "failed" && (capture.decision as { retry?: string } | null)?.retry === "stt";
}
