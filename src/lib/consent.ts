/**
 * AI processing consent, given once per person on the app's consent screen (apps/mobile/app/(auth)/consent.tsx) or the
 * web's (src/components/auth/ConsentGate.tsx) and stored on the user (auth_users.ai_consent_at), so it follows them to every device. GET /api/me reports it.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { authUsers } from "@/lib/db/schema";

/**
 * Records that `userId` agreed to AI processing and returns when they first did. Idempotent: agreeing again keeps the
 * first time (a retried request or a second device does not move it). Null when no such user exists.
 */
export async function recordAiConsent(userId: string, now: Date = new Date()): Promise<Date | null> {
  const [row] = await db
    .update(authUsers)
    .set({ aiConsentAt: sql`coalesce(${authUsers.aiConsentAt}, ${now.toISOString()}::timestamptz)`, updatedAt: now })
    .where(eq(authUsers.id, userId))
    .returning({ aiConsentAt: authUsers.aiConsentAt });
  return row?.aiConsentAt ?? null;
}
