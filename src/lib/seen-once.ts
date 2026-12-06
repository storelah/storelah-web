/**
 * The phone's once-per-account moments (round 93), each a time on the user, as consent is, so another device or a
 * reinstall doesn't show it again; GET /api/me reports both:
 * - `tour`: the first-open tour (apps/mobile/src/features/onboarding), first finished or skipped (auth_users.tour_seen_at,
 *   POST /api/me/tour). The tour itself never reaches the server; only this flag does.
 * - `expensesOffer`: the "Set up Expenses" popup, answered with Set up now or Later (auth_users.expenses_offered_at,
 *   POST /api/me/expenses-offer).
 */
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { authUsers } from "@/lib/db/schema";

export type SeenOnce = "tour" | "expensesOffer";

/** Records that `userId` has seen `what`; the first time is kept. Null when no such user exists. */
export async function recordSeenOnce(userId: string, what: SeenOnce, now: Date = new Date()): Promise<Date | null> {
  const column = what === "tour" ? authUsers.tourSeenAt : authUsers.expensesOfferedAt;
  const at = sql`coalesce(${column}, ${now.toISOString()}::timestamptz)`;
  const [row] = await db
    .update(authUsers)
    .set(what === "tour" ? { tourSeenAt: at, updatedAt: now } : { expensesOfferedAt: at, updatedAt: now })
    .where(eq(authUsers.id, userId))
    .returning({ at: column });
  return row?.at ?? null;
}
