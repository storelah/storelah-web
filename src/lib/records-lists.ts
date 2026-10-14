/**
 * Extra reads for the list components (src/lib/registry/types: upcoming, kanban, filter_chips) that the shared loaders in records.ts do not
 * cover yet. Same rules as records.ts: scoped to one collection, inside withTenant, field keys and values bound.
 */
import { sql } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import type { RecordCol } from "@/lib/records";

/**
 * One field's raw value for a handful of entries (the upcoming list's second line), by entry id. Bounded by the
 * ids given (upcomingRows returns at most 20).
 */
export async function fieldValuesById(tenantId: string, col: Pick<RecordCol, "id">, ids: string[], field: string): Promise<Map<string, unknown>> {
  if (ids.length === 0) return new Map();
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ id: string; v: unknown }>(sql`
      select id, data->${field}::text as v from records
      where tenant_id = ${tenantId}::uuid and collection_id = ${col.id}::uuid and id in (${sql.join(
        ids.slice(0, 50).map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`),
  );
  return new Map(rows.map((r) => [r.id, r.v]));
}
