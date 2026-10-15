/**
 * Deleting a person's account data, run by Better Auth's `user.deleteUser.beforeDelete` (src/lib/auth.ts) before it
 * removes the user, their sessions and accounts. Order matters, so that a failure keeps the account rather than
 * leaving a user whose data is half gone:
 *   1. the workspace's files in the bucket (`<tenantId>/`): a failure throws, and the user is kept;
 *   2. the AI usage log keeps its cost rows but loses what was sent and returned (payload, error text);
 *   3. the workspace row itself, on the owner connection (tenants only has a SELECT policy for app_user); every
 *      tenant table cascades from it (apps, collections, fields, records, captures, conversations, templates...).
 * It must not import src/lib/auth.ts (auth.ts imports it).
 */
import { eq, or } from "drizzle-orm";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { DEMO_TENANT_ID } from "@/lib/db/workspace";
import { deleteObjectsByPrefix } from "@/lib/storage/s3";

export type AccountDeleteDeps = { deleteObjectsByPrefix: (prefix: string) => Promise<number> };

/**
 * Removes everything `userId` owns. `sessionTenantId` is what the session said; the stored auth_users.tenant_id wins
 * (a session can be stale), and no workspace means only the usage log is scrubbed. Refuses the shared demo tenant.
 * Returns how many stored files were removed.
 */
export async function deleteAccountData(userId: string, sessionTenantId: string | null, deps: AccountDeleteDeps = { deleteObjectsByPrefix }): Promise<{ objects: number }> {
  const [row] = await db.select({ tenantId: t.authUsers.tenantId }).from(t.authUsers).where(eq(t.authUsers.id, userId)).limit(1);
  const tenantId = row?.tenantId ?? null;
  if (tenantId === DEMO_TENANT_ID) throw new Error("Refusing to delete the shared demo workspace.");

  const objects = tenantId ? await deps.deleteObjectsByPrefix(`${tenantId}/`) : 0;

  await db.transaction(async (tx) => {
    const owned = tenantId ? or(eq(t.aiUsageLog.tenantId, tenantId), eq(t.aiUsageLog.userId, userId)) : eq(t.aiUsageLog.userId, userId);
    await tx.update(t.aiUsageLog).set({ payload: null, error: null }).where(owned);
    if (tenantId) await tx.delete(t.tenants).where(eq(t.tenants.id, tenantId));
  });

  console.info(JSON.stringify({ event: "account.deleted", userId, tenantId, objects, staleSession: (sessionTenantId ?? null) !== tenantId }));
  return { objects };
}
