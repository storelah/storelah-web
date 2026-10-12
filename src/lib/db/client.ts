import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { hasSimulationCookie } from "@/lib/admin/simulation-request";
import { env } from "@/lib/env";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pool?: Pool };

/**
 * One pool per process; Next.js dev hot-reloads modules, so it is cached on globalThis. DATABASE_URL points at PgBouncer
 * in transaction mode when one is deployed, so the pool is small (DB_POOL_MAX, default 5): PgBouncer, not this pool,
 * absorbs the concurrency. Nothing here may rely on session state outside a transaction (see withTenant).
 */
export const pool =
  globalForDb.pool ??
  new Pool({
    connectionString: env.databaseUrl(),
    max: env.dbPoolMax(),
    // Close idle connections after 30 s, so a quiet replica frees its PgBouncer client slots.
    idleTimeoutMillis: 30_000,
    // Waiting this long for a connection (a new one, or a free one from a busy pool) is an error, not a hang.
    connectionTimeoutMillis: 15_000,
  });
globalForDb.pool = pool;

export const db = drizzle(pool, { schema });
export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Runs `fn` inside a transaction scoped to one tenant.
 *
 * `SET LOCAL ROLE app_user` drops superuser privileges so RLS is enforced, and
 * `set_config('app.tenant_id', ..., true)` publishes the tenant to the policies
 * for the rest of this transaction only (the third argument = transaction-local,
 * which is what makes this safe behind a connection pooler).
 *
 * While the request carries a simulate-account cookie (an admin viewing someone else's account), the transaction
 * is opened READ ONLY first, so Postgres itself refuses any write: the last line of defence should a route miss
 * the read-only checks in src/lib/access.ts and the proxy. Outside a request (scripts) there is no cookie.
 */
export async function withTenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const readOnly = await hasSimulationCookie();
  return db.transaction(async (tx) => {
    if (readOnly) await tx.execute(sql`set transaction read only`);
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    await tx.execute(sql`set local role app_user`);
    return fn(tx);
  });
}
