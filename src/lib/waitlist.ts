/**
 * The waitlist: who joined (payload.waitlist, shown in the Payload admin as "Waitlist") and the one confirmation
 * email each of them gets. Server only; written through the app's owner connection like the other Payload tables the
 * app uses (src/lib/db/payload-tables.ts), so POST /api/waitlist never loads Payload.
 *
 * The confirmation goes through Resend after the response (the route schedules it with `after()`), so a slow or failing
 * mail provider never delays or fails a signup. It is sent once per address: only for a new row, with an idempotency
 * key per address so a retry within Resend's window cannot send it twice. The row records the outcome:
 * `confirmationSentAt` on success, `confirmationError` (short) on failure.
 *
 * Every email carries an unsubscribe link (PDPA: anyone can withdraw consent) and the one-click List-Unsubscribe
 * headers (RFC 8058) for the mail client's own button. The link names the row by id with an HMAC signature, never the
 * address. Unsubscribing deletes the row: the address is off the list, and joining again adds it as a new sign-up.
 * (Rows unsubscribed before that change still carry `unsubscribedAt` and are treated the same as gone.)
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { render } from "@react-email/render";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { Resend } from "resend";
import { WAITLIST_SUBJECT, WaitlistJoinedEmail, waitlistJoinedText } from "@/emails/WaitlistJoined";
import { db } from "@/lib/db/client";
import { waitlist } from "@/lib/db/payload-tables";
import { env } from "@/lib/env";

/** "jane.doe@example.com" -> "j***@example.com", for logs. */
export const maskEmail = (email: string) => email.replace(/^(.).*@/, "$1***@");

/** Adds an address. Returns the new row's id, or null when it was already on the list (nothing changes then). */
export async function addToWaitlist(entry: { email: string; source: string | null; userAgent: string | null; ipHash: string | null }): Promise<number | null> {
  const [row] = await db
    .insert(waitlist)
    .values({ ...entry, joinedAt: new Date() })
    .onConflictDoNothing({ target: waitlist.email })
    .returning({ id: waitlist.id });
  if (row) return row.id;
  // Already on the list. Someone who had unsubscribed and joins again is back on it, as a new sign-up.
  const [back] = await db
    .update(waitlist)
    .set({ unsubscribedAt: null, confirmationSentAt: null, confirmationError: null, joinedAt: new Date(), source: entry.source, updatedAt: new Date() })
    .where(and(eq(waitlist.email, entry.email), isNotNull(waitlist.unsubscribedAt)))
    .returning({ id: waitlist.id });
  return back?.id ?? null;
}

/** How many addresses are on the waitlist and still subscribed. */
export async function waitlistCount(): Promise<number> {
  return db.$count(waitlist, isNull(waitlist.unsubscribedAt));
}

/** The unsubscribe signature for a row: an HMAC of its id under a key of its own, derived from BETTER_AUTH_SECRET. */
export function unsubscribeToken(id: number) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Missing environment variable BETTER_AUTH_SECRET.");
  const key = createHmac("sha256", secret).update("storelah:waitlist-unsubscribe:v1").digest();
  return createHmac("sha256", key).update(String(id)).digest("base64url").slice(0, 32);
}

/** True when `token` is the signature for row `id`. */
export function validUnsubscribe(id: number, token: string) {
  if (!Number.isSafeInteger(id) || id <= 0 || typeof token !== "string") return false;
  const want = Buffer.from(unsubscribeToken(id));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The page that asks to confirm (for the link in the email). */
export const unsubscribePageUrl = (id: number) => `${env.publicBaseUrl()}/unsubscribe?id=${id}&t=${unsubscribeToken(id)}`;
/** The endpoint that unsubscribes on POST (for the one-click header). */
export const unsubscribeApiUrl = (id: number) => `${env.publicBaseUrl()}/api/waitlist/unsubscribe?id=${id}&t=${unsubscribeToken(id)}`;

/** Takes the row off the waitlist (deletes it). Doing it again is a no-op. */
export async function unsubscribe(id: number): Promise<void> {
  await db.delete(waitlist).where(eq(waitlist.id, id));
}

/** True while row `id` is on the list and subscribed: false once it was deleted or (older rows) marked unsubscribed. */
export async function isSubscribed(id: number): Promise<boolean> {
  const [row] = await db.select({ unsubscribedAt: waitlist.unsubscribedAt }).from(waitlist).where(eq(waitlist.id, id)).limit(1);
  return !!row && !row.unsubscribedAt;
}

export type WaitlistMessage = { from: string; to: string; replyTo: string; subject: string; html: string; text: string; headers: Record<string, string> };
/** Hands one message to the mail provider. Resolves with an error message instead of throwing. */
export type SendMail = (message: WaitlistMessage, idempotencyKey: string) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;

/** The confirmation email for `to` (row `id`), rendered (HTML and plain text) with its one-click unsubscribe headers. */
export async function waitlistMessage(to: string, id: number): Promise<WaitlistMessage> {
  const cfg = env.waitlistEmail();
  return {
    from: cfg.from,
    to,
    replyTo: cfg.replyTo,
    subject: WAITLIST_SUBJECT,
    html: await render(WaitlistJoinedEmail({ email: to, unsubscribeUrl: unsubscribePageUrl(id) })),
    text: waitlistJoinedText(to, unsubscribePageUrl(id)),
    headers: { "List-Unsubscribe": `<${unsubscribeApiUrl(id)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

/** The same key for the same address every time, so Resend drops a repeat (keys hold for 24 hours). */
export const confirmationIdempotencyKey = (email: string) => `waitlist-joined/${createHash("sha256").update(email).digest("hex").slice(0, 40)}`;

function resendSender(apiKey: string): SendMail {
  const resend = new Resend(apiKey);
  return async (m, idempotencyKey) => {
    try {
      const { data, error } = await resend.emails.send(
        { from: m.from, to: m.to, replyTo: m.replyTo, subject: m.subject, html: m.html, text: m.text, headers: m.headers, tags: [{ name: "category", value: "waitlist_joined" }] },
        { idempotencyKey },
      );
      if (error || !data) return { ok: false, error: error ? `${error.name}: ${error.message}` : "no response" };
      return { ok: true, id: data.id };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  };
}

/** The sender to use, or null when RESEND_API_KEY is not set (then nothing is sent). */
export function waitlistSender(): SendMail | null {
  const key = env.waitlistEmail().resendApiKey;
  return key ? resendSender(key) : null;
}

/**
 * Sends the confirmation for a row just added and records the outcome on it. Never throws: a failure is logged with
 * the address masked and kept in `confirmationError` for the admin list. `send` is injectable for tests.
 */
export async function sendWaitlistConfirmation(id: number, email: string, send: SendMail | null = waitlistSender()): Promise<"sent" | "failed" | "skipped"> {
  if (!send) return "skipped";
  // Never to someone who unsubscribed (they may have done so between joining and this send).
  if (!(await isSubscribed(id))) return "skipped";
  let outcome: { ok: true; id: string } | { ok: false; error: string };
  try {
    outcome = await send(await waitlistMessage(email, id), confirmationIdempotencyKey(email));
  } catch (e) {
    outcome = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  try {
    await db
      .update(waitlist)
      .set(outcome.ok ? { confirmationSentAt: new Date(), confirmationError: null, updatedAt: new Date() } : { confirmationError: outcome.error.slice(0, 300), updatedAt: new Date() })
      .where(eq(waitlist.id, id));
  } catch (e) {
    console.error(`waitlist: could not record the confirmation for ${maskEmail(email)}`, e);
  }
  if (!outcome.ok) console.error(`waitlist: confirmation to ${maskEmail(email)} failed: ${outcome.error}`);
  return outcome.ok ? "sent" : "failed";
}
