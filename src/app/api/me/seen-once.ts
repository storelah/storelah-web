import { NextResponse } from "next/server";
import { SIGN_IN_MESSAGE } from "@storelah/shared/api/errors";
import { getAccess, guardApi } from "@/lib/access";
import { recordSeenOnce, type SeenOnce } from "@/lib/seen-once";

const NO_STORE = { "cache-control": "no-store" };

/**
 * POST -> { ok: true } for /api/me/tour and /api/me/expenses-offer (round 93): the signed-in, admitted user saw a
 * once-per-account moment (src/lib/seen-once.ts). Takes no body; the first time is kept. Refused while an admin
 * simulates an account (guardApi).
 */
export async function postSeenOnce(req: Request, what: SeenOnce): Promise<Response> {
  const denied = await guardApi(req);
  if (denied) return denied;
  const access = await getAccess();
  if (!access.signedIn) return NextResponse.json({ error: SIGN_IN_MESSAGE }, { status: 401, headers: NO_STORE });
  const at = await recordSeenOnce(access.userId, what);
  if (!at) return NextResponse.json({ error: SIGN_IN_MESSAGE }, { status: 401, headers: NO_STORE });
  return NextResponse.json({ ok: true as const }, { headers: NO_STORE });
}
