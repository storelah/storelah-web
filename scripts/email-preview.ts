/**
 * Renders the waitlist confirmation email to an HTML file you can open in a browser, plus its plain-text part.
 * Usage: pnpm email:preview [out.html] [--send-test]
 *
 * Writes .email-preview/waitlist-joined.html (and .txt) by default. When the public base URL is localhost, the
 * wordmark is pointed at public/ on disk so the preview shows it without a running server.
 *
 * --send-test sends one copy through Resend to Resend's test inbox (delivered@resend.dev, never a real person), to
 * check the API key and the From domain. Needs RESEND_API_KEY.
 */
import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { env } from "@/lib/env";
import { confirmationIdempotencyKey, waitlistMessage, waitlistSender } from "@/lib/waitlist";

const TEST_INBOX = "delivered@resend.dev";

async function main() {
  const args = process.argv.slice(2);
  const sendTest = args.includes("--send-test");
  const out = path.resolve(args.find((a) => !a.startsWith("--")) ?? ".email-preview/waitlist-joined.html");

  const message = await waitlistMessage(TEST_INBOX);
  const base = env.publicBaseUrl();
  const html = /^http:\/\/(localhost|127\.0\.0\.1)/.test(base) ? message.html.replaceAll(`${base}/`, pathToFileURL(path.resolve("public")).href + "/") : message.html;

  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, html);
  writeFileSync(out.replace(/\.html?$/, "") + ".txt", `Subject: ${message.subject}\nFrom: ${message.from}\nReply-To: ${message.replyTo}\n\n${message.text}\n`);
  console.log(`Wrote ${out} (${(html.length / 1024).toFixed(1)} KB) and its .txt`);
  console.log(`Subject: ${message.subject}\nFrom: ${message.from}\nReply-To: ${message.replyTo}\nWordmark: ${base}/brand/storelah-wordmark-email@2x.png`);

  if (!sendTest) return;
  const send = waitlistSender();
  if (!send) throw new Error("RESEND_API_KEY is not set: nothing sent.");
  // A fresh key, so a second test run is not swallowed as a repeat of the first.
  const result = await send(message, `${confirmationIdempotencyKey(TEST_INBOX)}-${Date.now()}`);
  console.log(result.ok ? `Sent to ${TEST_INBOX}: ${result.id}` : `Send failed: ${result.error}`);
  if (!result.ok) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
