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
import { ensureWorkspace, NO_WORKSPACE_TENANT_ID } from "@/lib/db/workspace";

export { DEMO_TENANT_ID } from "@/lib/db/workspace";

/** The workspace of the user this request acts as. Cached per render, as many components ask. */
export const currentTenantId = cache(async (): Promise<string> => {
  const access = await requireAccess();
  if (access.simulation) {
    const [row] = await db.select({ tenantId: t.authUsers.tenantId }).from(t.authUsers).where(eq(t.authUsers.id, access.userId)).limit(1);
    return row?.tenantId ?? NO_WORKSPACE_TENANT_ID;
  }
  return ensureWorkspace(access.userId, access.name);
});
