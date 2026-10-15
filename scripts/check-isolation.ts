/**
 * Pre-release tenant isolation check. Runs in Railway's pre-deploy step (pnpm release) after the migrations and seeds,
 * and exits non-zero (blocking the deploy, so the previous deployment stays live) when the database does not isolate
 * tenants:
 *
 *   1. a tenant shared by more than one user (auth_users.tenant_id). The tenant is the isolation boundary, so two
 *      users on one tenant see each other's data; 0012 once backfilled every existing user onto the demo tenant.
 *   2. a tenant-scoped table without row-level security enabled.
 *   3. a tenant-scoped table without a policy that compares against current_setting('app.tenant_id').
 *   4. app_user missing, a superuser or BYPASSRLS (either ignores every policy).
 *   5. withTenant's role switch not taking: after set_config('app.tenant_id', ..., true) and
 *      set_config('role', 'app_user', true) in a transaction, current_user must be app_user.
 *
 * Tenant-scoped tables are derived from the catalog: every public table with a tenant_id column, plus every table
 * with a policy on app.tenant_id (tenants itself). SYSTEM_TABLES lists the few that carry tenant_id without RLS on
 * purpose: auth, metering and the admin read and write them on the owner connection. The one read inside withTenant
 * is the template author line (ownerName in src/lib/templates/templates.ts), which selects the workspace user's own
 * auth_users.name and filters on app.tenant_id itself. A new table with tenant_id must either get a policy or be added
 * there, deliberately.
 *
 * Out of scope: table privileges. app_user keeps the blanket table grant on these tables (and on the other tables
 * without tenant_id), so they rely on the code's own filters, not on Postgres. This check covers what RLS enforces.
 *
 * Read-only: every query runs in a READ ONLY transaction and the role-switch probe is rolled back. Prints counts,
 * booleans and table names only, never row data. Connects with DATABASE_DIRECT_URL (session state, no PgBouncer),
 * else DATABASE_URL. Run by hand with pnpm db:check-isolation.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

const SYSTEM_TABLES = new Set(["auth_users", "ai_usage_log", "ai_usage_daily", "voice_conversations"]);
const TENANT_SETTING = "%app.tenant_id%";

type Check = { name: string; ok: boolean; detail: string };

async function main(): Promise<number> {
  const connectionString = process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("check-isolation: set DATABASE_DIRECT_URL or DATABASE_URL.");
    return 1;
  }
  const client = new Client({ connectionString });
  await client.connect();
  const checks: Check[] = [];
  try {
    await client.query("begin read only");

    const shared = await client.query<{ tenants: number; users: number }>(
      `select count(*)::int as tenants, coalesce(sum(n), 0)::int as users
         from (select count(*) as n from auth_users where tenant_id is not null group by tenant_id having count(*) > 1) s`,
    );
    const { tenants, users } = shared.rows[0];
    checks.push({ name: "one user per tenant", ok: tenants === 0, detail: `shared_tenants=${tenants} users_on_shared_tenants=${users}` });

    const tables = await client.query<{ table: string; rls: boolean; tenant_policies: number }>(
      `with scoped as (
         select c.oid, c.relname from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
          where n.nspname = 'public' and c.relkind in ('r', 'p')
         union
         select c.oid, c.relname from pg_policies p
           join pg_namespace n on n.nspname = p.schemaname
           join pg_class c on c.relnamespace = n.oid and c.relname = p.tablename
          where p.schemaname = 'public' and (p.qual like $1 or p.with_check like $1)
       )
       select s.relname as table, c.relrowsecurity as rls,
              (select count(*)::int from pg_policies p
                where p.schemaname = 'public' and p.tablename = s.relname
                  and (p.qual like $1 or p.with_check like $1)
                  and ('app_user' = any(p.roles) or 'public' = any(p.roles))) as tenant_policies
         from scoped s join pg_class c on c.oid = s.oid
        order by 1`,
      [TENANT_SETTING],
    );
    const scoped = tables.rows.filter((r) => !SYSTEM_TABLES.has(r.table));
    const noRls = scoped.filter((r) => !r.rls).map((r) => r.table);
    const noPolicy = scoped.filter((r) => r.tenant_policies === 0).map((r) => r.table);
    checks.push({ name: "tenant-scoped tables found", ok: scoped.length > 0, detail: `count=${scoped.length}` });
    checks.push({ name: "RLS enabled on every tenant-scoped table", ok: noRls.length === 0, detail: `missing=${noRls.length}${noRls.length ? ` (${noRls.join(", ")})` : ""}` });
    checks.push({ name: "app.tenant_id policy on every tenant-scoped table", ok: noPolicy.length === 0, detail: `missing=${noPolicy.length}${noPolicy.length ? ` (${noPolicy.join(", ")})` : ""}` });

    const role = await client.query<{ rolsuper: boolean; rolbypassrls: boolean }>(`select rolsuper, rolbypassrls from pg_roles where rolname = 'app_user'`);
    const r = role.rows[0];
    checks.push({ name: "app_user exists", ok: !!r, detail: `exists=${!!r}` });
    if (r) checks.push({ name: "app_user is not superuser nor BYPASSRLS", ok: !r.rolsuper && !r.rolbypassrls, detail: `superuser=${r.rolsuper} bypassrls=${r.rolbypassrls}` });
    await client.query("rollback");

    // The probe uses a random tenant id that no row has, so nothing is visible either way; rolled back regardless.
    try {
      await client.query("begin read only");
      await client.query(`select set_config('app.tenant_id', $1, true), set_config('role', 'app_user', true)`, [randomUUID()]);
      const who = await client.query<{ is_app_user: boolean; bypass: boolean }>(
        `select current_user = 'app_user' as is_app_user, (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) as bypass`,
      );
      const { is_app_user, bypass } = who.rows[0];
      checks.push({ name: "withTenant role switch leaves current_user = app_user", ok: is_app_user && !bypass, detail: `current_user_is_app_user=${is_app_user} bypass=${bypass}` });
    } catch (e) {
      checks.push({ name: "withTenant role switch leaves current_user = app_user", ok: false, detail: `error=${e instanceof Error ? e.message : String(e)}` });
    } finally {
      await client.query("rollback").catch(() => {});
    }
  } finally {
    await client.end();
  }

  for (const c of checks) console.log(`check-isolation: ${c.ok ? "PASS" : "FAIL"} ${c.name}: ${c.detail}`);
  const failed = checks.filter((c) => !c.ok).length;
  console.log(failed ? `check-isolation: ${failed} check(s) failed; tenants are not isolated, refusing to release.` : "check-isolation: all checks passed.");
  return failed ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error("check-isolation:", e instanceof Error ? e.message : e);
    process.exit(1);
  });
