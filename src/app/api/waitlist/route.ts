/**
 * The landing page's waitlist: POST { email, source? } stores the address once (trimmed, lower-cased) in the Payload
 * "Waitlist" collection (src/lib/waitlist.ts) so we can write when Storelah launches. Public, no sign-in (listed in
 * PUBLIC_API in src/proxy.ts). Answers only whether this address was already on the list, never anything about other
 * rows. A new address gets one short confirmation email, sent after the response (Resend; skipped without
 * RESEND_API_KEY), so the email can never slow down or fail the signup.
 */
import { createHmac } from "node:crypto";
import { after, NextResponse } from "next/server";
import { addToWaitlist, maskEmail, sendWaitlistConfirmation, waitlistSender } from "@/lib/waitlist";

const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 5;
/** Per-IP request counter. In memory: enough for one instance before launch. */
const hits = new Map<string, { count: number; since: number }>();

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const MAX_EMAIL = 254;
const MAX_SOURCE = 64;
const MAX_BODY = 2048;

/**
 * The caller's address for rate limiting: x-real-ip when the platform sets it, else the LAST x-forwarded-for hop (the
 * one the platform proxy appends). The first hop is whatever the client sent, so keying on it could be spoofed.
 */
function clientIp(req: Request) {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return req.headers.get("x-forwarded-for")?.split(",").map((h) => h.trim()).filter(Boolean).at(-1) || "unknown";
}

function rateLimited(ip: string, now: number) {
  if (hits.size > 10_000) for (const [k, v] of hits) if (now - v.since >= WINDOW_MS) hits.delete(k);
  const h = hits.get(ip);
  if (!h || now - h.since >= WINDOW_MS) {
    hits.set(ip, { count: 1, since: now });
    return false;
  }
  h.count += 1;
  return h.count > MAX_PER_WINDOW;
}

/** Salted hash of the IP, kept only to spot abuse; the raw address is never stored. */
function hashIp(ip: string) {
  const secret = process.env.BETTER_AUTH_SECRET;
  return secret && ip !== "unknown" ? createHmac("sha256", secret).update(`storelah:waitlist:${ip}`).digest("hex") : null;
}

export async function POST(req: Request) {
  const ip = clientIp(req);
  if (rateLimited(ip, Date.now())) return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });

  const tooLarge = NextResponse.json({ ok: false, error: "invalid_email" }, { status: 400 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return tooLarge;
  const text = await req.text().catch(() => "");
  if (text.length > MAX_BODY) return tooLarge;
  const body = (() => {
    try {
      return JSON.parse(text) as { email?: unknown; source?: unknown } | null;
    } catch {
      return null;
    }
  })();
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > MAX_EMAIL || !EMAIL.test(email)) {
    return NextResponse.json({ ok: false, error: "invalid_email" }, { status: 400 });
  }
  const source = typeof body?.source === "string" && body.source.trim() ? body.source.trim().slice(0, MAX_SOURCE) : null;

  try {
    const id = await addToWaitlist({ email, source, userAgent: req.headers.get("user-agent")?.slice(0, 512) ?? null, ipHash: hashIp(ip) });
    // Only a new address gets the email; joining again answers the same and sends nothing. No RESEND_API_KEY: no sender.
    const send = id !== null ? waitlistSender() : null;
    if (id !== null && send) after(() => sendWaitlistConfirmation(id, email, send));
    return NextResponse.json({ ok: true, alreadyJoined: id === null });
  } catch (error) {
    console.error(`waitlist: could not store ${maskEmail(email)}`, error);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
