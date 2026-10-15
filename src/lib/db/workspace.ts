/**
 * Creating a user's workspace (tenant). Apart from tenant.ts so it carries no request or auth imports: scripts and
 * the tenant isolation test call it directly.
 */
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

/** The shared workspace from before per-user workspaces. Only scripts and seeds use it now; requests never do. */
export const DEMO_TENANT_ID = "00000000-0000-4000-8000-000000000001";

/**
 * A tenant id no row can have (no tenants row exists for it), so RLS matches nothing. Used when a simulated user
 * has no workspace yet: the simulation is read-only, so it must not create one, and an empty view is the truth.
 */
export const NO_WORKSPACE_TENANT_ID = "00000000-0000-4000-8000-000000000000";

/**
 * The user's workspace, created on first use. One user, one tenant: auth_users.tenant_id is unique (schema.ts), so the
 * database itself refuses a second user in a workspace, and this never hands out a tenant someone else has.
 *
 * Race-safe: the user row is locked (SELECT ... FOR UPDATE) before the check, so two first requests at once wait for
 * each other and the second sees the tenant the first created instead of making a second, orphaned one. Should the
 * write still collide (a unique violation on the new tenant id), the transaction rolls back, tenant row included, and
 * the user's row is read again rather than failing the request. Runs on the owner connection: auth_users is not under
 * RLS, and creating a tenant is the one step that cannot happen inside a tenant's own transaction.
 */
export async function ensureWorkspace(userId: string, name: string): Promise<string> {
  const existing = await workspaceOf(userId);
  if (existing) return existing;
  try {
    return await db.transaction(async (tx) => {
      const [locked] = await tx.select({ tenantId: t.authUsers.tenantId }).from(t.authUsers).where(eq(t.authUsers.id, userId)).for("update");
      if (!locked) throw new Error("No such user.");
      if (locked.tenantId) return locked.tenantId;
      const label = name.trim() || "My";
      const [tenant] = await tx.insert(t.tenants).values({ name: `${label}'s workspace` }).returning({ id: t.tenants.id });
      await tx.update(t.authUsers).set({ tenantId: tenant.id, updatedAt: new Date() }).where(eq(t.authUsers.id, userId));
      return tenant.id;
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const after = await workspaceOf(userId);
    if (after) return after;
    throw e;
  }
}

async function workspaceOf(userId: string): Promise<string | null> {
  const [row] = await db.select({ tenantId: t.authUsers.tenantId }).from(t.authUsers).where(eq(t.authUsers.id, userId)).limit(1);
  return row?.tenantId ?? null;
}

/** Postgres unique_violation (23505); drizzle wraps the driver's error as its cause. */
function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}
