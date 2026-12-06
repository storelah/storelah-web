/**
 * GET /api/me's body (src/app/api/me/route.ts), and the admission rule getAccess() uses (src/lib/access.ts). Pure, so
 * tests can check it without a request.
 */
import type { ResponseOf } from "@storelah/shared/api/contracts";
import type { Access } from "@/lib/access";
import type { QuotaUsage } from "@/lib/rate-limit-core";

/** Past the pre-release gate: the code was entered (prereleaseAt set), or the gate is off. */
export function isAdmitted(prereleaseAt: Date | string | null | undefined, gate: boolean): boolean {
  return prereleaseAt != null || !gate;
}

/** Who is signed in and what they may do. `usage` is only counted for an admitted person. */
export function meBody(access: Extract<Access, { signedIn: true }>, { gate, usage }: { gate: boolean; usage: QuotaUsage[] }): ResponseOf<"me"> {
  return {
    signedIn: true,
    admitted: access.admitted,
    gate,
    user: { id: access.userId, name: access.name, email: access.email, image: access.image, role: access.role },
    readOnly: !!access.simulation,
    usage: access.admitted ? usage.map((u) => ({ ...u, resetsAt: u.resetsAt.toISOString() })) : [],
    aiConsentAt: access.aiConsentAt == null ? null : new Date(access.aiConsentAt).toISOString(),
    tourSeenAt: access.tourSeenAt == null ? null : new Date(access.tourSeenAt).toISOString(),
    expensesOfferedAt: access.expensesOfferedAt == null ? null : new Date(access.expensesOfferedAt).toISOString(),
  };
}
