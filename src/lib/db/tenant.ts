/**
 * Tenant resolution. The demo has no login yet, so every request belongs to
 * the seeded demo tenant. When auth arrives (Better Auth, organisation id =
 * tenant id) this is the one function that changes.
 */
export const DEMO_TENANT_ID = "00000000-0000-4000-8000-000000000001";

export async function currentTenantId(): Promise<string> {
  return DEMO_TENANT_ID;
}
