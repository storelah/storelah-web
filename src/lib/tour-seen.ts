/**
 * The phone's first-open tour (round 93: apps/mobile/src/features/onboarding), shown once per account: when it was first
 * finished or skipped is stored on the user (auth_users.tour_seen_at), as consent is, so another device or a reinstall
 * doesn't show it again. GET /api/me reports it. The tour itself never reaches the server; only this flag does.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { authUsers } from "@/lib/db/schema";

/** Records that `userId` has seen the tour; the first time is kept. Null when no such user exists. */
export async function recordTourSeen(userId: string, now: Date = new Date()): Promise<Date | null> {
  const [row] = await db
    .update(authUsers)
    .set({ tourSeenAt: sql`coalesce(${authUsers.tourSeenAt}, ${now.toISOString()}::timestamptz)`, updatedAt: now })
    .where(eq(authUsers.id, userId))
    .returning({ tourSeenAt: authUsers.tourSeenAt });
  return row?.tourSeenAt ?? null;
}
