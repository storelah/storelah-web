/**
 * Everyone who has signed in, with what is in their workspace and what they have cost, for the admin users page.
 * Runs on the owner connection (no RLS) because it looks across all tenants; only admin pages call it. Each count
 * is one GROUP BY subquery joined to the users, so the page costs a fixed number of queries however many users.
 */
import { count, desc, eq, isNull, max, sql } from "drizzle-orm";
import { readDb as db } from "@/lib/db/read";
import { waitlist } from "@/lib/db/payload-tables";
import * as t from "@/lib/db/schema";

export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: t.UserRole;
  admitted: boolean;
  tenantId: string | null;
  joinedAt: Date;
  lastActiveAt: Date | null;
  apps: number;
  entries: number;
  conversations: number;
  cost: number;
  tokens: number;
  calls: number;
};

const n = (v: unknown) => Number(v ?? 0);
const latest = (...ds: (Date | string | null | undefined)[]) =>
  ds.reduce<Date | null>((acc, d) => {
    if (!d) return acc;
    const date = d instanceof Date ? d : new Date(d);
    return !acc || date > acc ? date : acc;
  }, null);

function userRowsQuery() {
  const appsPer = db.select({ tenantId: t.apps.tenantId, apps: count().as("apps") }).from(t.apps).groupBy(t.apps.tenantId).as("apps_per");
  const entriesPer = db.select({ tenantId: t.records.tenantId, entries: count().as("entries") }).from(t.records).groupBy(t.records.tenantId).as("entries_per");
  const convosPer = db
    .select({ userId: t.conversations.userId, conversations: count().as("conversations"), lastAt: max(t.conversations.updatedAt).as("convo_last") })
    .from(t.conversations)
    .groupBy(t.conversations.userId)
    .as("convos_per");
  const sessionsPer = db
    .select({ userId: t.authSessions.userId, lastAt: max(t.authSessions.updatedAt).as("session_last") })
    .from(t.authSessions)
    .groupBy(t.authSessions.userId)
    .as("sessions_per");
  // From the daily rollup: the per-call log is a bounded debug log, not a complete record.
  const usagePer = db
    .select({
      userId: t.aiUsageDaily.userId,
      cost: sql<string>`sum(${t.aiUsageDaily.cost})`.as("cost"),
      tokens: sql<string>`sum(${t.aiUsageDaily.inputTokens} + ${t.aiUsageDaily.outputTokens})`.as("tokens"),
      calls: sql<string>`sum(${t.aiUsageDaily.calls})`.as("calls"),
      lastAt: max(t.aiUsageDaily.updatedAt).as("usage_last"),
    })
    .from(t.aiUsageDaily)
    .groupBy(t.aiUsageDaily.userId)
    .as("usage_per");

  return db
    .select({
      id: t.authUsers.id,
      name: t.authUsers.name,
      email: t.authUsers.email,
      image: t.authUsers.image,
      role: t.authUsers.role,
      prereleaseAt: t.authUsers.prereleaseAt,
      tenantId: t.authUsers.tenantId,
      joinedAt: t.authUsers.createdAt,
      apps: appsPer.apps,
      entries: entriesPer.entries,
      conversations: convosPer.conversations,
      cost: usagePer.cost,
      tokens: usagePer.tokens,
      calls: usagePer.calls,
      sessionLast: sessionsPer.lastAt,
      convoLast: convosPer.lastAt,
      usageLast: usagePer.lastAt,
    })
    .from(t.authUsers)
    .leftJoin(appsPer, eq(appsPer.tenantId, t.authUsers.tenantId))
    .leftJoin(entriesPer, eq(entriesPer.tenantId, t.authUsers.tenantId))
    .leftJoin(convosPer, eq(convosPer.userId, t.authUsers.id))
    .leftJoin(sessionsPer, eq(sessionsPer.userId, t.authUsers.id))
    .leftJoin(usagePer, eq(usagePer.userId, t.authUsers.id))
    .$dynamic();
}

type RawRow = Awaited<ReturnType<typeof userRowsQuery>>[number];

function toRow(r: RawRow): AdminUserRow {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    image: r.image,
    role: r.role === "admin" ? "admin" : "user",
    admitted: r.prereleaseAt != null,
    tenantId: r.tenantId,
    joinedAt: r.joinedAt,
    lastActiveAt: latest(r.sessionLast, r.convoLast, r.usageLast),
    apps: n(r.apps),
    entries: n(r.entries),
    conversations: n(r.conversations),
    cost: n(r.cost),
    tokens: n(r.tokens),
    calls: n(r.calls),
  };
}

/** All users, newest first. */
export async function listAdminUsers(): Promise<AdminUserRow[]> {
  const rows = await userRowsQuery().orderBy(desc(t.authUsers.createdAt));
  return rows.map(toRow);
}

/** One user with the same figures, or null. */
export async function getAdminUser(id: string): Promise<AdminUserRow | null> {
  const [row] = await userRowsQuery().where(eq(t.authUsers.id, id)).limit(1);
  return row ? toRow(row) : null;
}

/** Their spend per model, most expensive first, for the user detail page. */
export async function spendByModel(userId: string) {
  const rows = await db
    .select({
      model: t.aiUsageDaily.model,
      cost: sql<string>`sum(${t.aiUsageDaily.cost})`,
      tokens: sql<string>`sum(${t.aiUsageDaily.inputTokens} + ${t.aiUsageDaily.outputTokens})`,
      calls: sql<string>`sum(${t.aiUsageDaily.calls})`,
      currency: max(t.aiUsageDaily.currency),
    })
    .from(t.aiUsageDaily)
    .where(eq(t.aiUsageDaily.userId, userId))
    .groupBy(t.aiUsageDaily.model)
    .orderBy(desc(sql`sum(${t.aiUsageDaily.cost})`));
  return rows.map((r) => ({ model: r.model, cost: n(r.cost), tokens: n(r.tokens), calls: n(r.calls), currency: r.currency ?? "USD" }));
}

/** How many addresses are on the waitlist and still subscribed (older rows can carry `unsubscribedAt`). */
export async function waitlistCount(): Promise<number> {
  return db.$count(waitlist, isNull(waitlist.unsubscribedAt));
}
