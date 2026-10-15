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
  const { confirmationIdempotencyKey, sendWaitlistConfirmation, unsubscribeToken, validUnsubscribe, waitlistMessage } = await import("@/lib/waitlist");
  const { POST: UNSUBSCRIBE } = await import("@/app/api/waitlist/unsubscribe/route");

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
    const m = await waitlistMessage(email, r1!.id);
    const words = m.text.split(/\s+/).filter((w) => /\w/.test(w)).length;
    check("subject", m.subject === "Your storelah early access is confirmed", m.subject);
    check("Reply-To set", !!m.replyTo, m.replyTo);
    check(
      "one-click unsubscribe headers (RFC 8058) with a signed https link",
      /^<https?:\/\/[^>]+\/api\/waitlist\/unsubscribe\?id=\d+&t=[\w-]+>$/.test(m.headers["List-Unsubscribe"] ?? "") && m.headers["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click",
      m.headers,
    );
    check("unsubscribe link in the HTML and the text, without the address", /\/unsubscribe\?id=\d+&amp;t=/.test(m.html) && /\/unsubscribe\?id=\d+&t=/.test(m.text) && !/unsubscribe[^"\s]*@/.test(m.html + m.text));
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

    // Unsubscribing.
    const id = r1!.id;
    const unsub = (t: string, body?: string) =>
      UNSUBSCRIBE(new Request(`http://localhost/api/waitlist/unsubscribe?id=${id}&t=${t}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body }));
    check("signature checks", validUnsubscribe(id, unsubscribeToken(id)) && !validUnsubscribe(id + 1, unsubscribeToken(id)) && !validUnsubscribe(id, "x"));
    check("bad signature -> 400, nothing changes", (await unsub("forged")).status === 400 && !!(await row()));
    const one = await unsub(unsubscribeToken(id), "List-Unsubscribe=One-Click");
    const r4 = await row();
    check("one-click POST -> 200, row deleted", one.status === 200 && !r4, r4);
    check("unsubscribing again -> 200", (await unsub(unsubscribeToken(id))).status === 200);
    check("unsubscribed -> nothing sent", (await sendWaitlistConfirmation(id, email, async () => ({ ok: true, id: "should-not-send" }))) === "skipped");
    const rejoin = await post({ email });
    const r5 = await row();
    check("joining again -> back on the list as new", rejoin.json.alreadyJoined === false && r5?.unsubscribedAt === null && r5?.confirmationSentAt === null, { rejoin, r5 });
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
