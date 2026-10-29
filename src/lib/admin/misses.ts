/**
 * The query behind the capture misses on the admin users page (the rules are ./misses-shape.ts). Reads record_edits,
 * which changeRecord writes. Runs on the owner connection (no RLS) because it looks across all tenants; only admin
 * pages call it.
 */
import { and, count, eq, gte, inArray, min, sql } from "drizzle-orm";
import { readDb as db } from "@/lib/db/read";
import * as t from "@/lib/db/schema";
import { CAPTURED_SOURCES } from "@/lib/record-edits";
import { countMisses, type MissCounts } from "./misses-shape";

/**
 * Where the log's watch begins: the creation of the earliest captured entry it holds a change for, across every
 * workspace (an entry is watched for a day from its capture, so this is at most that day before logging began). Entries
 * captured before it were never watched, so they count in neither the misses nor the rate's denominator. Null while
 * nothing is logged yet.
 */
async function loggedSince(): Promise<Date | null> {
  const [row] = await db.select({ at: min(t.recordEdits.recordCreatedAt) }).from(t.recordEdits);
  return row?.at ?? null;
}

/**
 * Every workspace's misses, or one's with `tenantId`: three small queries however many users. Edits are read one row
 * per changed entry with its earliest correction (not a tick; changeRecord logs only within the widest window), which
 * countMisses then sorts into windows; both they and the captured entries are those saved since the log began.
 */
export async function missesByTenant(tenantId?: string): Promise<Map<string, MissCounts>> {
  const since = await loggedSince();
  if (!since) return new Map();
  const gap = sql<string>`extract(epoch from ${min(sql`${t.recordEdits.editedAt} - ${t.recordEdits.recordCreatedAt}`)}) * 1000`;
  const [edited, captured] = await Promise.all([
    db
      .select({ tenantId: t.recordEdits.tenantId, gapMs: gap })
      .from(t.recordEdits)
      .where(
        and(
          eq(t.recordEdits.tick, false),
          gte(t.recordEdits.recordCreatedAt, since),
          tenantId ? eq(t.recordEdits.tenantId, tenantId) : undefined,
        ),
      )
      .groupBy(t.recordEdits.tenantId, t.recordEdits.recordId),
    db
      .select({ tenantId: t.records.tenantId, n: count() })
      .from(t.records)
      .where(
        and(
          inArray(t.records.source, [...CAPTURED_SOURCES]),
          gte(t.records.createdAt, since),
          tenantId ? eq(t.records.tenantId, tenantId) : undefined,
        ),
      )
      .groupBy(t.records.tenantId),
  ]);
  return countMisses(
    edited.map((e) => ({ tenantId: e.tenantId, firstGapMs: Number(e.gapMs) })),
    new Map(captured.map((c) => [c.tenantId, c.n])),
  );
}
