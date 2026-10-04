/**
 * Tenant resolution: every user has their own workspace (tenant), so RLS shows each person only what they made.
 * Resolving a tenant requires an admitted user, so no data path can run for an anonymous request. While an admin
 * simulates an account, getAccess() is the target user, so this resolves the TARGET's workspace.
 */
import { eq } from "drizzle-orm";
import { cache } from "react";
import { requireAccess } from "@/lib/access";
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
 * The user's workspace, created on first use. Race-safe: the user row is locked (SELECT ... FOR UPDATE) before the
 * check, so two first requests at once wait for each other and the second sees the tenant the first created
 * instead of making a second, orphaned one. Runs on the owner connection: auth_users is not under RLS, and
 * creating a tenant is the one step that cannot happen inside a tenant's own transaction.
 */
export async function ensureWorkspace(userId: string, name: string): Promise<string> {
  const [row] = await db.select({ tenantId: t.authUsers.tenantId }).from(t.authUsers).where(eq(t.authUsers.id, userId)).limit(1);
  if (row?.tenantId) return row.tenantId;
  return db.transaction(async (tx) => {
    const [locked] = await tx.select({ tenantId: t.authUsers.tenantId }).from(t.authUsers).where(eq(t.authUsers.id, userId)).for("update");
    if (!locked) throw new Error("No such user.");
    if (locked.tenantId) return locked.tenantId;
    const label = name.trim() || "My";
    const [tenant] = await tx.insert(t.tenants).values({ name: `${label}'s workspace` }).returning({ id: t.tenants.id });
    await tx.update(t.authUsers).set({ tenantId: tenant.id, updatedAt: new Date() }).where(eq(t.authUsers.id, userId));
    return tenant.id;
  });
}

/** The workspace of the user this request acts as. Cached per render, as many components ask. */
export const currentTenantId = cache(async (): Promise<string> => {
  const access = await requireAccess();
  if (access.simulation) {
    const [row] = await db.select({ tenantId: t.authUsers.tenantId }).from(t.authUsers).where(eq(t.authUsers.id, access.userId)).limit(1);
    return row?.tenantId ?? NO_WORKSPACE_TENANT_ID;
  }
  return ensureWorkspace(access.userId, access.name);
});
