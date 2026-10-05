/**
 * The admin audit trail (admin_audit): every privileged action with who, whom, when and from where. Written on the
 * owner connection, as the table is not tenant data.
 */
import { desc, eq, or } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/lib/db/client";
import { readDb } from "@/lib/db/read";
import * as t from "@/lib/db/schema";

export type AdminAction = "simulate_start" | "simulate_end";

/** The caller's address as the hosting proxy reports it (first hop of x-forwarded-for), and their browser. */
async function origin() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  return { ip, userAgent: h.get("user-agent")?.slice(0, 512) ?? null };
}

export async function writeAudit(entry: { adminId: string; action: AdminAction; targetUserId: string | null; detail?: Record<string, unknown> }) {
  await db.insert(t.adminAudit).values({ ...entry, ...(await origin()) });
}

/** Latest entries about one user (as the target) or by them (as the admin), with the acting admin's name. */
export async function auditAbout(userId: string, limit = 20) {
  return readDb
    .select({
      id: t.adminAudit.id,
      at: t.adminAudit.at,
      action: t.adminAudit.action,
      adminId: t.adminAudit.adminId,
      adminName: t.authUsers.name,
      targetUserId: t.adminAudit.targetUserId,
      ip: t.adminAudit.ip,
      userAgent: t.adminAudit.userAgent,
      detail: t.adminAudit.detail,
    })
    .from(t.adminAudit)
    .leftJoin(t.authUsers, eq(t.authUsers.id, t.adminAudit.adminId))
    .where(or(eq(t.adminAudit.targetUserId, userId), eq(t.adminAudit.adminId, userId)))
    .orderBy(desc(t.adminAudit.at))
    .limit(limit);
}
