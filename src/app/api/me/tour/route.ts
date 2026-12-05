import { NextResponse } from "next/server";
import { SIGN_IN_MESSAGE } from "@storelah/shared/api/errors";
import { getAccess, guardApi } from "@/lib/access";
import { recordTourSeen } from "@/lib/tour-seen";

const NO_STORE = { "cache-control": "no-store" };

/**
 * POST -> { ok: true }: the signed-in, admitted user finished or skipped the phone's first-open tour (round 93). Takes no
 * body; the first time is kept. Refused while an admin simulates an account (guardApi).
 */
export async function POST(req: Request) {
  const denied = await guardApi(req);
  if (denied) return denied;
  const access = await getAccess();
  if (!access.signedIn) return NextResponse.json({ error: SIGN_IN_MESSAGE }, { status: 401, headers: NO_STORE });
  const at = await recordTourSeen(access.userId);
  if (!at) return NextResponse.json({ error: SIGN_IN_MESSAGE }, { status: 401, headers: NO_STORE });
  return NextResponse.json({ ok: true as const }, { headers: NO_STORE });
}
