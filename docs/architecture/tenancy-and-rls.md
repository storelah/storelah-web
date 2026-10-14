# Tenancy and row-level security

Every table has `tenant_id` and a permissive policy for role `app_user`:

```sql
USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid)
```

A table whose rows hang under another tenant-scoped table also checks, on write, that the parent is one this tenant can
see: `tenantPolicy(table, [[column, parent]])` adds `and (column is null or exists (select 1 from parent p where p.id =
column))` to WITH CHECK. A foreign key ignores RLS, so without it a crafted id could put a record, field, component or
capture under another tenant's table or app. The parent is read under its own policy, so another tenant's id is simply
not found. Covered: collections and components (`app_id` -> apps); fields, records, deleted_records and captures
(`collection_id` -> collections). Only for parents with a foreign key, so a row can never point at a parent that is gone
and fail its own updates.

The policies are declared in `src/lib/db/schema.ts` with `pgPolicy` and emitted by drizzle-kit (`entities.roles: true`). The hand-written part of `drizzle/0000_baseline.sql` creates the grants and makes `app_user` `NOBYPASSRLS NOLOGIN`.

## Request scoping

`withTenant(tenantId, fn)` in `src/lib/db/client.ts` opens a transaction, runs `select set_config('app.tenant_id', $1, true)` (transaction-local) and `set local role app_user`, then runs `fn(tx)`. Because both are transaction-scoped, this is safe behind a pooler in transaction mode. The connection user (postgres locally) keeps its privileges for migrations and seeds, which run outside `withTenant`.

## Tenant resolution

`currentTenantId()` in `src/lib/db/tenant.ts` returns the seeded demo tenant. When auth is added (Better Auth with the Organization plugin was the research recommendation), the organisation id becomes the tenant id and this is the one function to change.

## Proof

`pnpm smoke` creates a second tenant and asserts it cannot read the first tenant's records or collections and cannot insert a row carrying the first tenant's id.

`agent/tests/tenant-isolation.test.ts` goes through the data layer (`src/lib/*`) as two people: neither can read or
change the other's apps, captures, records, fields or conversations, nor hang a row under the other's table. It needs a
migrated throwaway Postgres (`TEST_DATABASE_URL`, see its header) and is skipped without one.

CI (`.github/workflows/tests.yml`) runs it on every pull request against a migrated `postgres:17`, so it is never
skipped there. Every deploy also runs `pnpm db:check-isolation` after the migrations (see `docs/setup/railway.md`): one
user per tenant, RLS and an `app.tenant_id` policy on every tenant-scoped table, `app_user` neither superuser nor
`BYPASSRLS`, and the `withTenant` role switch taking effect.
