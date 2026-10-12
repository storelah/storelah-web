/**
 * How every node-postgres pool in the app is made: the app pool (client.ts), the admin read-only pool (read.ts) and,
 * through its adapter options, Payload's (payload.config.ts).
 *
 * The problem these settings solve: a pooled connection can die while it sits idle, and nothing notices until the next
 * query writes to it and gets `read ECONNRESET` back. Railway's TCP proxy closes connections it thinks are idle, Docker
 * Desktop's port forwarding resets them when PgBouncer or the VM restarts, a laptop's sleep breaks them all. The pool
 * then hands the dead connection to the next request, and a plain session lookup in the root layout fails the page.
 *
 * Three layers, cheapest first:
 * - Idle connections are closed after 10 s, well under any proxy's idle cutoff, so few live long enough to be dropped.
 * - TCP keepalive on every connection, so a checked-out connection waiting on a slow transaction still shows traffic to
 *   the proxy, and a dead peer is eventually noticed by the OS instead of on the next query.
 * - `error` listeners on the pool and on each connection. When an idle connection's socket errors, pg-pool removes it and
 *   emits `error` on the pool; when a checked-out one's does (a transaction's, say), the connection itself emits `error`
 *   after failing its query. With no listener either is an uncaught exception, which takes `next start` down.
 * What is left is a connection that died silently between two queries: it can only be found by using it. For that one
 * case a plain read (pool.query with a SELECT, as Better Auth's session lookup is) is run once more, on a fresh
 * connection; see retryLostReads.
 */
import type { EventEmitter } from "node:events";
import { Client, Pool, type PoolConfig, type QueryConfig, type QueryResult } from "pg";

/** Settings shared by every pool; each caller adds its URL, `max` and any startup `options`. */
export const poolDefaults = {
  // Under any proxy's idle cutoff (Railway's, PgBouncer's client_idle_timeout, a NAT's), and frees PgBouncer client
  // slots quickly on a quiet replica.
  idleTimeoutMillis: 10_000,
  // Waiting this long for a connection (a new one, or a free one from a busy pool) is an error, not a hang.
  connectionTimeoutMillis: 15_000,
  // Probes start after 10 s of silence on a socket: idle pooled connections are closed before then, so this is for
  // connections held through a long transaction.
  keepAlive: true,
  keepAliveInitialDelayMillis: 10_000,
} satisfies PoolConfig;

/** Creates a pool with poolDefaults, the error listener and the one-shot read retry. `name` labels its log lines. */
export function createPool(name: string, config: PoolConfig): Pool {
  const full = { ...poolDefaults, ...config };
  const pool = new Pool(full);
  watchPool(pool, name);
  retryLostReads(pool, name, full);
  return pool;
}

/**
 * Logs (instead of throwing) the errors pg-pool emits for connections that die while idle. By then the pool has already
 * removed the connection and opens a new one on demand, so there is nothing else to do.
 *
 * Each new connection also gets an `error` listener of its own. pg emits `error` on a connection whose socket fails
 * while it is checked out (db.transaction holds one through pool.connect), after failing the query that was running;
 * that query's caller already gets the error (and an idle connection's reaches the pool listener above), so this one
 * does nothing but keep the event from being unhandled. pg-pool's own idle handling is a separate listener.
 *
 * Safe to call again on the same pool (Payload's onInit can run more than once in dev). Typed as a plain EventEmitter
 * because Payload's adapter brings its own copy of pg's types.
 */
export function watchPool(pool: EventEmitter, name: string): void {
  if (pool.listenerCount("error") > 0) return;
  pool.on("error", (error: unknown) => {
    console.warn(`[db] ${name}: an idle connection was closed (${describe(error)}); it was dropped from the pool.`);
  });
  pool.on("connect", (client: EventEmitter) => {
    client.on("error", () => {});
  });
}

/** The connection itself died (reset, broken pipe, closed by the server or a proxy), as opposed to the query failing. */
export function isConnectionLost(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ECONNRESET" || code === "EPIPE" || /Connection terminated unexpectedly/i.test(error.message);
}

/** A single SELECT statement: safe to run twice. Anything else (writes, CTEs that may write, several statements) is not. */
function isPlainRead(text: string): boolean {
  return /^\s*select\b/i.test(text) && !text.includes(";");
}

/**
 * Wraps `pool.query` so a plain read that fails because its connection was already dead is run once more, on a new
 * connection opened just for it. Only `pool.query` is covered, not transactions (db.transaction / withTenant check a
 * client out with pool.connect), so a retry never re-runs part of a transaction. Writes are never retried: a reset can
 * arrive after the server ran the statement, and running it again could apply it twice.
 *
 * The retry does not go back through the pool: when one idle connection was dropped the others usually were too, and
 * the pool would hand out the next dead one. The broken connection itself is discarded by the pool as it is released
 * with the error; the other dead ones are found and discarded the same way, by the next query that draws each of them.
 */
function retryLostReads(pool: Pool, name: string, config: PoolConfig): void {
  const query = pool.query;
  pool.query = function (this: Pool, ...args: unknown[]) {
    const [statement, values] = args;
    const text = typeof statement === "string" ? statement : (statement as Partial<QueryConfig> | undefined)?.text;
    const promised = !args.some((a) => typeof a === "function") && !hasSubmit(statement);
    if (!promised || typeof text !== "string" || !isPlainRead(text)) return Reflect.apply(query, this, args);

    return (Reflect.apply(query, this, args) as Promise<QueryResult>).catch(async (error: unknown) => {
      if (!isConnectionLost(error)) throw error;
      console.warn(`[db] ${name}: connection lost during a read (${describe(error)}); retrying once on a new connection.`);
      return queryOnNewConnection(config, statement as string | QueryConfig, values as unknown[] | undefined);
    });
  } as Pool["query"];
}

/** One query on a connection of its own, closed straight after. The pool's settings apply (URL, timeouts, keepalive). */
async function queryOnNewConnection(config: PoolConfig, statement: string | QueryConfig, values: unknown[] | undefined) {
  const client = new Client(config);
  // A socket error after the query finished must not become an uncaught exception.
  client.on("error", () => {});
  await client.connect();
  try {
    return await client.query(statement, values);
  } finally {
    await client.end().catch(() => {});
  }
}

/** Cursors and streams (pg-cursor, pg-query-stream) are submitted, not awaited: left to pg as they are. */
function hasSubmit(statement: unknown): boolean {
  return typeof statement === "object" && statement !== null && typeof (statement as { submit?: unknown }).submit === "function";
}

/** The error's code and message, never the query or its parameters (they can hold session tokens). */
function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = (error as NodeJS.ErrnoException).code;
  return code ? `${code}: ${error.message}` : error.message;
}
