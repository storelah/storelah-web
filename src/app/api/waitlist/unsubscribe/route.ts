/**
 * POST /api/waitlist/unsubscribe?id=<row>&t=<signature>: takes the address off the waitlist's mailings (sets
 * `unsubscribedAt`). Two callers: the mail client's one-click button (RFC 8058: List-Unsubscribe-Post, a form body of
 * "List-Unsubscribe=One-Click", no cookies) and the /unsubscribe page's button. Public (under /api/waitlist in
 * PUBLIC_API, src/proxy.ts); the HMAC signature is the only authority, and the answer never says whose row it was.
 * Only POST acts: a GET (a link scanner opening the URL) changes nothing.
 */
import { NextResponse } from "next/server";
import { unsubscribe, validUnsubscribe } from "@/lib/waitlist";

export async function POST(req: Request) {
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  const token = url.searchParams.get("t") ?? "";
  if (!validUnsubscribe(id, token)) return NextResponse.json({ ok: false, error: "invalid_link" }, { status: 400 });
  try {
    await unsubscribe(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(`waitlist: could not unsubscribe row ${id}`, error);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}
