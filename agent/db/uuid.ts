/**
 * RFC 4122 version-5 UUIDs (SHA-1, name-based). A record's id is derived from `${sessionId}:${turnId}:${collectionId}`,
 * so a turn that is processed twice (a retried RPC, a re-fired Jev call, a reconnect) hits the same primary key and the
 * insert's `on conflict do nothing` turns the second write into a no-op instead of a duplicate entry.
 */
import { createHash } from "node:crypto";

/** Fixed namespace of the voice agent's ids. Changing it would break idempotency across a deploy; never change it. */
export const AGENT_UUID_NAMESPACE = "6f1c2a4e-9b7d-5e3f-8a21-4c0d9e7b6a15";

function uuidBytes(uuid: string): Buffer {
  const hex = uuid.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error(`Not a UUID: ${uuid}`);
  return Buffer.from(hex, "hex");
}

export function uuidv5(name: string, namespace: string = AGENT_UUID_NAMESPACE): string {
  const hash = createHash("sha1").update(uuidBytes(namespace)).update(Buffer.from(name, "utf8")).digest();
  const b = hash.subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50; // version 5
  b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
