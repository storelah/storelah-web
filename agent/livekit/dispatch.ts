/**
 * The agent dispatch's job metadata (signed into the user's token by src/app/api/livekit/token) and what it means for
 * the session's start. Pure: tested in agent/tests/rpc-readiness.test.ts.
 */
import { DISPATCH_PURPOSES, type DispatchMetadata, type DispatchPurpose } from "../contracts";
import { UUID_RE } from "../db/uuid";
import { GREETING } from "../speech/phrase-cache";

/** The dispatch metadata, or null when it is missing or malformed (the job is then refused). */
export function parseDispatchMetadata(raw: string | undefined): DispatchMetadata | null {
  try {
    const m = JSON.parse(raw || "") as Partial<DispatchMetadata> | null;
    if (m && typeof m.tenantId === "string" && UUID_RE.test(m.tenantId) && typeof m.userId === "string" && m.userId.length > 0 && m.userId.length <= 200) {
      // An unknown purpose is treated as the default rather than refusing the job.
      const purpose: DispatchPurpose = DISPATCH_PURPOSES.includes(m.purpose as DispatchPurpose) ? (m.purpose as DispatchPurpose) : "voice";
      return { tenantId: m.tenantId, userId: m.userId, purpose };
    }
  } catch {}
  return null;
}

/**
 * The line said once the session has started, or null for none. A capture-reply channel says nothing of its own: the
 * first audio must be the acknowledgement of the capture it was opened for.
 */
export function greetingFor(purpose: DispatchPurpose | undefined): string | null {
  return purpose === "capture_reply" ? null : GREETING;
}
