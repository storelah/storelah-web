/**
 * One-off remedy for tenants shared by more than one user (the old migration 0012 put every user who existed then on
 * the demo tenant). The tenant is the isolation boundary, so those users see each other's data, the deploy's
 * db:check-isolation fails, and migration 0001 (UNIQUE auth_users.tenant_id) cannot be added.
 *
 * For each shared tenant it keeps ONE user on it (the earliest created, or the one named with --keep) and detaches the
 * others (tenant_id = null). A detached user gets a fresh, empty workspace on their next request (ensureWorkspace in
 * src/lib/db/workspace.ts). Everything already in the shared tenant stays with the kept user: rows carry tenant_id, not
 * an owner, so they cannot be split per user automatically. Decide who keeps it before applying.
 *
 * Dry run by default: prints each shared tenant's id, its users' ids (no names or emails) and who would stay. --apply
 * makes the change in one transaction (rows locked, re-read, then updated) and re-counts afterwards. Idempotent: with
 * no shared tenant left it does nothing.
 *
 * Usage, from a local checkout with DATABASE_DIRECT_URL pointing at the database. Production's Postgres is private, so
 * open a tunnel first with `railway connect Postgres --tunnel-only` (see docs/setup/railway.md, "Running the database
 * scripts against production"); the running app image may predate this script, so do not rely on the service shell.
 *   pnpm db:split-shared-tenants                          # dry run
 *   pnpm db:split-shared-tenants --keep=<user id> ...     # dry run, choosing who stays
 *   pnpm db:split-shared-tenants --apply [--keep=...]     # do it
 */
import "dotenv/config";
import { Client } from "pg";

type Member = { tenant_id: string; user_id: string; created_at: Date };

async function main(): Promise<number> {
  const apply = process.argv.includes("--apply");
  const keep = new Set(process.argv.filter((a) => a.startsWith("--keep=")).map((a) => a.slice("--keep=".length)));
  const connectionString = process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("split-shared-tenants: set DATABASE_DIRECT_URL or DATABASE_URL.");
    return 1;
  }
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(apply ? "begin" : "begin read only");
    const r = await client.query<Member>(
      `select u.tenant_id, u.id as user_id, u.created_at from auth_users u
        where u.tenant_id in (select tenant_id from auth_users where tenant_id is not null group by tenant_id having count(*) > 1)
        order by u.tenant_id, u.created_at, u.id
        ${apply ? "for update" : ""}`,
    );
    const byTenant = new Map<string, Member[]>();
    for (const m of r.rows) byTenant.set(m.tenant_id, [...(byTenant.get(m.tenant_id) ?? []), m]);
    if (byTenant.size === 0) {
      await client.query("rollback");
      console.log("split-shared-tenants: no tenant has more than one user; nothing to do.");
      return 0;
    }

    const detach: string[] = [];
    for (const [tenant, members] of byTenant) {
      const named = members.filter((m) => keep.has(m.user_id));
      if (named.length > 1) {
        await client.query("rollback");
        console.error(`split-shared-tenants: --keep names ${named.length} users of tenant ${tenant}; name at most one per tenant. Nothing was changed.`);
        return 1;
      }
      const keeper = named[0] ?? members[0];
      console.log(`split-shared-tenants: tenant ${tenant}: ${members.length} users; keeps ${keeper.user_id}${named.length ? " (--keep)" : " (earliest created)"}`);
      for (const m of members) {
        if (m.user_id === keeper.user_id) continue;
        console.log(`split-shared-tenants:   detach ${m.user_id} (gets a new, empty workspace on next sign-in)`);
        detach.push(m.user_id);
      }
    }
    const unknownKeep = [...keep].filter((id) => !r.rows.some((m) => m.user_id === id));
    if (unknownKeep.length) console.warn(`split-shared-tenants: --keep ids not on any shared tenant (ignored): ${unknownKeep.join(", ")}`);

    if (!apply) {
      await client.query("rollback");
      console.log(`split-shared-tenants: dry run: would detach ${detach.length} user(s) from ${byTenant.size} tenant(s). Re-run with --apply to do it.`);
      return 0;
    }

    const u = await client.query("update auth_users set tenant_id = null, updated_at = now() where id = any($1::text[])", [detach]);
    const left = await client.query<{ n: number }>(
      "select count(*)::int as n from (select 1 from auth_users where tenant_id is not null group by tenant_id having count(*) > 1) s",
    );
    if (left.rows[0].n !== 0) {
      await client.query("rollback");
      console.error(`split-shared-tenants: ${left.rows[0].n} tenant(s) still shared after the update; rolled back, nothing was changed.`);
      return 1;
    }
    await client.query("commit");
    console.log(`split-shared-tenants: detached ${u.rowCount} user(s); no tenant is shared now.`);
    return 0;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error("split-shared-tenants:", e instanceof Error ? e.message : e);
    process.exit(1);
  });
