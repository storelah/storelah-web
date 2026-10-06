import { sql } from "drizzle-orm";
import { guardApi, requireAccess } from "@/lib/access";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

/** The most one heartbeat may add: the client sends every 60 s, plus slack for a late timer. */
const MAX_SECONDS_PER_CALL = 75;
/** Slack over the wall-clock time since the row was last touched (clocks, request latency). */
const SLACK_SECONDS = 5;

/**
 * POST { seconds } from the browser's activity heartbeat (src/components/ActivityHeartbeat.tsx): adds the seconds the
 * signed-in user actively used the app to today's row (Kuala Lumpur day) in user_activity_daily, one upsert.
 *
 * The server does not trust the number: it is clamped to MAX_SECONDS_PER_CALL, and a call can add no more than the time
 * since the row was last updated (plus a little slack), so a page that fires heartbeats in a loop cannot inflate the
 * figure. guardApi refuses visitors and, while an admin simulates an account, the write (the client does not send then).
 * Always 204: nothing on the page waits on it.
 */
export async function POST(req: Request) {
  const denied = await guardApi();
  if (denied) return denied;
  const { userId } = await requireAccess();
  let seconds = 0;
  try {
    const body = (await req.json()) as { seconds?: unknown };
    seconds = typeof body.seconds === "number" && Number.isFinite(body.seconds) ? Math.round(body.seconds) : 0;
  } catch {
    // A body that is not JSON adds nothing.
  }
  seconds = Math.max(0, Math.min(MAX_SECONDS_PER_CALL, seconds));
  if (seconds === 0) return new Response(null, { status: 204 });

  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
  const a = t.userActivityDaily;
  await db
    .insert(a)
    .values({ userId, day, activeSeconds: seconds })
    .onConflictDoUpdate({
      target: [a.userId, a.day],
      set: {
        activeSeconds: sql`least(86400, ${a.activeSeconds} + least(excluded.active_seconds, greatest(0, floor(extract(epoch from now() - ${a.updatedAt}))::int + ${SLACK_SECONDS})))`,
        updatedAt: sql`now()`,
      },
    });
  return new Response(null, { status: 204 });
}
