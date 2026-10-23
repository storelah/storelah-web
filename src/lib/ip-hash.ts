/**
 * A caller's IP address as the app keeps it: never the address, only a salted hash (HMAC-SHA-256 under
 * BETTER_AUTH_SECRET, separated by purpose so the same address hashes differently per use). The waitlist stores one to
 * spot abuse; the per-IP rate limits key their counters and log lines with one. The privacy page promises exactly this.
 */
import { createHmac } from "node:crypto";

/** The salted hash of `ip` for `purpose`, or null when there is no address or no secret. */
export function hashIp(ip: string, purpose: string): string | null {
  const secret = process.env.BETTER_AUTH_SECRET;
  return secret && ip && ip !== "unknown" ? createHmac("sha256", secret).update(`storelah:${purpose}:${ip}`).digest("hex") : null;
}

/** The rate limiter's subject for a per-IP limit: "ip:<hash>", or "ip:unknown". */
export const ipSubject = (ip: string) => `ip:${hashIp(ip, "rate-limit") ?? "unknown"}`;
