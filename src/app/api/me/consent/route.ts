import { NextResponse } from "next/server";
import { SIGN_IN_MESSAGE } from "@storelah/shared/api/errors";
import { getAccess, guardApi } from "@/lib/access";
import { recordAiConsent } from "@/lib/consent";

const NO_STORE = { "cache-control": "no-store" };

/**
 * POST -> { ok: true }: the signed-in, admitted user agrees to AI processing (the app's or the web's consent screen). Takes no body;
 * the time is the server's and the first one is kept. Refused while an admin simulates an account (guardApi), so
 * consent is only ever given by the person themselves.
 */
export async function POST(req: Request) {
  const denied = await guardApi(req);
  if (denied) return denied;
  const access = await getAccess();
  if (!access.signedIn) return NextResponse.json({ error: SIGN_IN_MESSAGE }, { status: 401, headers: NO_STORE });
  const at = await recordAiConsent(access.userId);
  if (!at) return NextResponse.json({ error: SIGN_IN_MESSAGE }, { status: 401, headers: NO_STORE });
  return NextResponse.json({ ok: true as const }, { headers: NO_STORE });
}
