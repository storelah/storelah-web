/**
 * Guard for scripts that create the demo tenant or write demo data into it (seed, seed-sample, smoke). Every user owns
 * exactly one workspace; a demo tenant on a real database is a shared workspace waiting to happen (migration 0012 once
 * moved every existing user into it). These scripts therefore run only against a local database, and never with
 * NODE_ENV=production, unless ALLOW_SEED=1 says the person really means it.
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
