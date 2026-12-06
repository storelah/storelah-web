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
import { NO_WORKSPACE_TENANT_ID } from "@/lib/db/workspace";
import { env } from "@/lib/env";
import { isAdmitted } from "@/lib/me";
import { accountWorkspace } from "@/lib/templates/new-workspace";

export { DEMO_TENANT_ID } from "@/lib/db/workspace";

/** The workspace of the user this request acts as. Cached per render, as many components ask. */
export const currentTenantId = cache(async (): Promise<string> => {
  const access = await requireAccess();
  if (access.simulation) {
    const [row] = await db.select({ tenantId: t.authUsers.tenantId }).from(t.authUsers).where(eq(t.authUsers.id, access.userId)).limit(1);
    return row?.tenantId ?? NO_WORKSPACE_TENANT_ID;
  }
  return accountWorkspace(access.userId, access.name);
});

/** Why tenantForUser found no workspace: no such user (deleted since the token was issued), or not let in yet. */
export type NoTenant = "no_user" | "not_admitted";

/**
 * The workspace of a user named by a verified access token (the /mcp route; there is no session cookie there). The
 * same rule as currentTenantId(): only an admitted user (pre-release code entered, or the gate off) gets one, created
 * on first use by accountWorkspace (with To-do, as a new workspace comes). Never a simulation: a token always acts as the person who signed in.
 */
export async function tenantForUser(userId: string): Promise<{ tenantId: string } | { refused: NoTenant }> {
  const [user] = await db.select({ name: t.authUsers.name, prereleaseAt: t.authUsers.prereleaseAt }).from(t.authUsers).where(eq(t.authUsers.id, userId)).limit(1);
  if (!user) return { refused: "no_user" };
  if (!isAdmitted(user.prereleaseAt, env.prereleaseGate())) return { refused: "not_admitted" };
  return { tenantId: await accountWorkspace(userId, user.name) };
}
