/**
 * A read-only view of the database for the admin dashboard's custom views (users, usage). Every session on this pool
 * starts with default_transaction_read_only on, so Postgres refuses any write it might attempt: the admin can look at
 * everything and change nothing through these pages. Admin actions that do write (starting a simulated session, its
 * audit row) go through the app's own guarded API routes and the normal connection instead.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/lib/env";
import * as schema from "./schema";

const globalForRead = globalThis as unknown as { readPool?: Pool };

/**
 * Small: only admins read through it. Cached on globalThis so dev hot reload does not open a pool per reload. On the
 * DIRECT url: default_transaction_read_only is a session setting passed at connect, which PgBouncer's transaction
 * pooling would refuse (or drop, handing the next transaction a writable connection).
 */
const readPool =
  globalForRead.readPool ??
  new Pool({ connectionString: env.databaseDirectUrl(), options: "-c default_transaction_read_only=on", max: 2, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 15_000 });
globalForRead.readPool = readPool;

export const readDb = drizzle(readPool, { schema });
