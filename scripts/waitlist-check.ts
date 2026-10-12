/**
 * Checks the waitlist end to end against the database in DATABASE_URL, without sending any email: POST /api/waitlist
 * (validation, new vs already joined, lower-casing) with RESEND_API_KEY removed, then the confirmation step with a fake
 * mail sender (success, provider error, thrown error, no key). Usage: pnpm waitlist:check
 *
 * Writes only rows under @waitlist-check.test and deletes them at the end. Needs both migrations applied
 * (pnpm db:migrate && pnpm payload:migrate).
 */
import "dotenv/config";
import { eq, like } from "drizzle-orm";

// Never reach Resend from a check, whatever .env holds.
delete process.env.RESEND_API_KEY;

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

async function main() {
  const { POST } = await import("@/app/api/waitlist/route");
  const { db, pool } = await import("@/lib/db/client");
  const { waitlist } = await import("@/lib/db/payload-tables");
  const { confirmationIdempotencyKey, sendWaitlistConfirmation, waitlistMessage } = await import("@/lib/waitlist");

  const tag = Date.now().toString(36);
  const email = `check-${tag}@waitlist-check.test`;
  let ip = 0;
  const post = async (body: unknown) => {
    const res = await POST(
      new Request("http://localhost/api/waitlist", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": `198.51.100.${++ip}`, "user-agent": "waitlist-check" },
        body: JSON.stringify(body),
      }),
    );
    return { status: res.status, json: (await res.json()) as { ok: boolean; alreadyJoined?: boolean; error?: string } };
  };
  const row = async () => (await db.select().from(waitlist).where(eq(waitlist.email, email)))[0];

  try {
    // The API contract.
    const bad = await post({ email: "not-an-email" });
    check("invalid email -> 400 invalid_email", bad.status === 400 && bad.json.error === "invalid_email", bad);

    const first = await post({ email: `  ${email.toUpperCase()} `, source: "waitlist-check" });
    check("new address -> ok, alreadyJoined false", first.status === 200 && first.json.ok && first.json.alreadyJoined === false, first);
    const r1 = await row();
    check("stored trimmed and lower-cased, with source and joinedAt", !!r1 && r1.source === "waitlist-check" && r1.joinedAt instanceof Date, r1);
    check("no key: nothing sent, nothing recorded", !!r1 && r1.confirmationSentAt === null && r1.confirmationError === null, r1);

    const again = await post({ email });
    check("same address again -> ok, alreadyJoined true (same message)", again.status === 200 && again.json.ok && again.json.alreadyJoined === true, again);

    // The message itself.
    const m = await waitlistMessage(email);
    const words = m.text.split(/\s+/).filter((w) => /\w/.test(w)).length;
    check("subject", m.subject === "Your storelah early access is confirmed", m.subject);
    check("Reply-To set, no bulk-mail headers", !!m.replyTo && !("List-Unsubscribe" in m.headers), m.headers);
    check("wordmark is an absolute PNG with alt text", /<img[^>]+alt="storelah"[^>]+src="https:\/\/[^"]+storelah-wordmark-email@2x\.png"|<img[^>]+src="https:\/\/[^"]+storelah-wordmark-email@2x\.png"[^>]+alt="storelah"/.test(m.html));
    check("no SVG in the HTML", !/<svg|\.svg"/i.test(m.html));
    check("names the address it confirms", m.html.includes(email) && m.text.includes(email));
    check("no dashes in the copy", !/[\u2013\u2014]|&mdash;|&ndash;/.test(m.html + m.text));
    check(`plain text is short (${words} words)`, words <= 170, words);
    check("idempotency key is stable per address", confirmationIdempotencyKey(email) === confirmationIdempotencyKey(email) && confirmationIdempotencyKey(email) !== confirmationIdempotencyKey(`x${email}`));

    // The confirmation step, with fake senders.
    check("no sender -> skipped", (await sendWaitlistConfirmation(r1!.id, email, null)) === "skipped");

    const failed = await sendWaitlistConfirmation(r1!.id, email, async () => ({ ok: false, error: "validation_error: domain not verified" }));
    const r2 = await row();
    check("provider error -> failed, error kept, not marked sent", failed === "failed" && r2?.confirmationSentAt === null && r2?.confirmationError?.includes("domain not verified") === true, r2);

    const thrown = await sendWaitlistConfirmation(r1!.id, email, async () => {
      throw new Error("network down");
    });
    check("thrown error -> failed, never throws", thrown === "failed" && (await row())?.confirmationError === "network down");

    let seen: { to: string; key: string } | null = null;
    const sent = await sendWaitlistConfirmation(r1!.id, email, async (msg, key) => ((seen = { to: msg.to, key }), { ok: true, id: "fake-id" }));
    const r3 = await row();
    check("success -> sent, confirmationSentAt set, error cleared", sent === "sent" && r3?.confirmationSentAt instanceof Date && r3?.confirmationError === null, r3);
    check("sent to the joiner with the idempotency key", seen !== null && (seen as { to: string }).to === email && (seen as { key: string }).key === confirmationIdempotencyKey(email), seen);
  } finally {
    await db.delete(waitlist).where(like(waitlist.email, "%@waitlist-check.test"));
    await pool.end();
  }

  console.log(failures ? `\n${failures} check(s) failed` : "\nAll waitlist checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
