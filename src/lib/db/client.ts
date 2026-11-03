import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import type { WriteActor } from "@storelah/shared/records/write-policy";
import { hasSimulationCookie } from "@/lib/admin/simulation-request";
import { env } from "@/lib/env";
import { createPool } from "./pool";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pool?: Pool };

/**
 * One pool per process; Next.js dev hot-reloads modules, so it is cached on globalThis (a reload reuses it instead of
 * opening another, and a config change here needs a dev server restart). DATABASE_URL points at PgBouncer in transaction
 * mode when one is deployed, so the pool is modest (DB_POOL_MAX, default 10): PgBouncer, not this pool, absorbs the
 * concurrency. Nothing here may rely on session state outside a transaction (see withTenant). Idle timeout, keepalive,
 * the idle-error listener and the retry of reads on a dropped connection come from createPool (./pool.ts).
 */
export const pool = globalForDb.pool ?? createPool("app", { connectionString: env.databaseUrl(), max: env.dbPoolMax() });
globalForDb.pool = pool;

export const db = drizzle(pool, { schema });
export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Runs `fn` inside a transaction scoped to one tenant.
 *
 * `set_config('role', 'app_user', true)` (= SET LOCAL ROLE app_user) drops superuser privileges so RLS is enforced,
 * and `set_config('app.tenant_id', ..., true)` publishes the tenant to the policies for the rest of this transaction
 * only (the third argument = transaction-local, which is what makes this safe behind a connection pooler). Both in one
 * statement: one round trip fewer on every tenant transaction (begin, this, the work, commit).
 *
 * While the request carries a simulate-account cookie (an admin viewing someone else's account), the transaction
 * is opened READ ONLY first, so Postgres itself refuses any write: the last line of defence should a route miss
 * the read-only checks in src/lib/access.ts and the proxy. Outside a request (scripts) there is no cookie.
 *
 * `actor` is who is writing, for the guards on records and fields (drizzle/0015_write_policy.sql), which hold every row
 * written in this transaction to it. Left out, it counts as speech, the actor that may do least.
 *
 * `isolation` is READ COMMITTED unless asked. "repeatable read" gives every statement in `fn` one snapshot, taken at its
 * first, so several reads agree with each other and a commit landing between them can't be counted twice
 * (src/lib/money/store.ts reads an app's money that way).
 */
export async function withTenant<T>(
  tenantId: string,
  fn: (tx: Tx) => Promise<T>,
  { actor, isolation }: { actor?: WriteActor; isolation?: "repeatable read" } = {},
): Promise<T> {
  const readOnly = await hasSimulationCookie();
  return db.transaction(
    async (tx) => {
      if (readOnly) await tx.execute(sql`set transaction read only`);
      await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true), set_config('role', 'app_user', true), set_config('app.write_actor', ${actor ?? ""}, true)`);
      return fn(tx);
    },
    isolation ? { isolationLevel: isolation } : undefined,
  );
}
