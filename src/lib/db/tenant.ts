/**
 * Tenant resolution. Every admitted user still shares the seeded demo tenant;
 * per-user or per-organisation tenants are the next step (organisation id =
 * tenant id). Resolving a tenant requires an admitted user, so no data path
 * can run for an anonymous request.
 */
import { requireAccess } from "@/lib/access";

export const DEMO_TENANT_ID = "00000000-0000-4000-8000-000000000001";

export async function currentTenantId(): Promise<string> {
  await requireAccess();
  return DEMO_TENANT_ID;
}
