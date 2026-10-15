/**
 * Guard for scripts that create the demo tenant or write demo data into it (seed, seed-sample, smoke). Every user owns
 * exactly one workspace; a demo tenant on a real database is a shared workspace waiting to happen (migration 0012 once
 * moved every existing user into it). These scripts therefore run only against a local database, and never with
 * NODE_ENV=production, unless ALLOW_SEED=1 says the person really means it. The mobile test scripts (smoke:mobile,
 * dev-session) use the stricter testDatabaseRefusal below: the test database on localhost:5499 and nothing else.
 */

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** Why the script must not run with this environment, or null when it may. Pure, so it is testable. */
export function seedRefusal(env: Record<string, string | undefined>): string | null {
  if (env.ALLOW_SEED === "1") return null;
  if (env.NODE_ENV === "production") return "NODE_ENV is production";
  const raw = env.DATABASE_URL;
  if (!raw) return "DATABASE_URL is not set";
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return "DATABASE_URL is not a valid URL";
  }
  // pg lets ?host= (or ?hostaddr=) override the URL's host, so a local-looking URL could still reach another server.
  if (parsed.searchParams.has("host") || parsed.searchParams.has("hostaddr")) return "DATABASE_URL sets its host in a query parameter";
  const host = parsed.hostname;
  // Only the host is ever printed, never the URL (it carries the password).
  if (!LOCAL_HOSTS.has(host)) return `DATABASE_URL points at ${host || "(no host)"}, not localhost or 127.0.0.1`;
  return null;
}

/** Exits the process before anything is written when `seedRefusal` objects. Call first thing in main(). */
export function assertLocalSeedTarget(script: string): void {
  const why = seedRefusal(process.env);
  if (!why) return;
  console.error(`${script}: refusing to run: ${why}. It creates or fills the demo tenant, which belongs on a local database only. Set ALLOW_SEED=1 to override.`);
  process.exit(1);
}

/** The only database the mobile smoke and the dev-session minter may touch: the throwaway test Postgres. */
const TEST_DB_PORT = "5499";

/**
 * Why the mobile test scripts (smoke:mobile, dev-session) must not run with this environment, or null when they may.
 * An allow-list, not a deny-list: DATABASE_URL, and DATABASE_DIRECT_URL when set (the `next dev` the smoke starts reads
 * it), must each be localhost or 127.0.0.1 on port 5499 with no host, hostaddr or port query parameter. Every other
 * port (5434 dev Postgres, 6434 its PgBouncer, 5432 another project) is refused, and ALLOW_SEED does not override it.
 * Pure, so it is testable; only the variable's name and the host:port are ever printed.
 */
export function testDatabaseRefusal(env: Record<string, string | undefined>): string | null {
  if (env.NODE_ENV === "production") return "NODE_ENV is production";
  for (const name of ["DATABASE_URL", "DATABASE_DIRECT_URL"] as const) {
    const raw = env[name];
    if (!raw) {
      if (name === "DATABASE_URL") return "DATABASE_URL is not set";
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return `${name} is not a valid URL`;
    }
    if (["host", "hostaddr", "port"].some((p) => parsed.searchParams.has(p))) return `${name} sets its host or port in a query parameter`;
    const where = `${parsed.hostname || "(no host)"}:${parsed.port || "(default port)"}`;
    if (!LOCAL_HOSTS.has(parsed.hostname) || parsed.port !== TEST_DB_PORT) return `${name} points at ${where}, not localhost:${TEST_DB_PORT}`;
  }
  return null;
}

/** Exits the process before anything is written when `testDatabaseRefusal` objects. Call first thing in main(). */
export function assertTestDatabase(script: string): void {
  const why = testDatabaseRefusal(process.env);
  if (!why) return;
  console.error(`${script}: refusing to run: ${why}. It writes test users and sessions, so it runs only against the test database (localhost:${TEST_DB_PORT}).`);
  process.exit(1);
}
