/**
 * The waitlist: who joined (payload.waitlist, shown in the Payload admin as "Waitlist") and the one confirmation
 * email each of them gets. Server only; written through the app's owner connection like the other Payload tables the
 * app uses (src/lib/db/payload-tables.ts), so POST /api/waitlist never loads Payload.
 *
 * The confirmation goes through Resend after the response (the route schedules it with `after()`), so a slow or failing
 * mail provider never delays or fails a signup. It is sent once per address: only for a new row, with an idempotency
 * key per address so a retry within Resend's window cannot send it twice. The row records the outcome:
 * `confirmationSentAt` on success, `confirmationError` (short) on failure.
 */
import { createHash } from "node:crypto";
import { render } from "@react-email/render";
import { eq } from "drizzle-orm";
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
  return row?.id ?? null;
}

export type WaitlistMessage = { from: string; to: string; replyTo: string; subject: string; html: string; text: string; headers: Record<string, string> };
/** Hands one message to the mail provider. Resolves with an error message instead of throwing. */
export type SendMail = (message: WaitlistMessage, idempotencyKey: string) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;

/**
 * The confirmation email for `to`, rendered (HTML and plain text). No List-Unsubscribe header: this is a single note
 * the person asked for by signing up, not a mailing, and bulk-mail headers push it toward Gmail's Promotions tab.
 */
export async function waitlistMessage(to: string): Promise<WaitlistMessage> {
  const cfg = env.waitlistEmail();
  return {
    from: cfg.from,
    to,
    replyTo: cfg.replyTo,
    subject: WAITLIST_SUBJECT,
    html: await render(WaitlistJoinedEmail({ email: to })),
    text: waitlistJoinedText(to),
    headers: {},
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
  let outcome: { ok: true; id: string } | { ok: false; error: string };
  try {
    outcome = await send(await waitlistMessage(email), confirmationIdempotencyKey(email));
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
