import { NextResponse } from "next/server";
import { SIGN_IN_MESSAGE } from "@storelah/shared/api/errors";
import { getAccess } from "@/lib/access";
import { env } from "@/lib/env";
import { meBody } from "@/lib/me";
import { weeklyUsage } from "@/lib/rate-limit";

const NO_STORE = { "cache-control": "no-store" };

/**
 * GET -> MeDTO: who is signed in, whether they are past the pre-release gate, and this week's quotas. Needs only a
 * session (not guardApi): the app asks it to decide between the invite screen and the app. While an admin simulates
 * an account it describes the target, read-only.
 */
export async function GET() {
  const access = await getAccess();
  if (!access.signedIn) return NextResponse.json({ error: SIGN_IN_MESSAGE }, { status: 401, headers: NO_STORE });
  const usage = access.admitted ? await weeklyUsage(access.userId) : [];
  return NextResponse.json(meBody(access, { gate: env.prereleaseGate(), usage }), { headers: NO_STORE });
}
