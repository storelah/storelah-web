# Tenancy and row-level security

Every table has `tenant_id` and a permissive policy for role `app_user`:

```sql
USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid)
```

The policies are declared in `src/lib/db/schema.ts` with `pgPolicy` and emitted by drizzle-kit (`entities.roles: true`). `drizzle/0001_grants.sql` creates the grants and makes `app_user` `NOBYPASSRLS NOLOGIN`.

## Request scoping

`withTenant(tenantId, fn)` in `src/lib/db/client.ts` opens a transaction, runs `select set_config('app.tenant_id', $1, true)` (transaction-local) and `set local role app_user`, then runs `fn(tx)`. Because both are transaction-scoped, this is safe behind a pooler in transaction mode. The connection user (postgres locally) keeps its privileges for migrations and seeds, which run outside `withTenant`.

## Tenant resolution

`currentTenantId()` in `src/lib/db/tenant.ts` returns the seeded demo tenant. When auth is added (Better Auth with the Organization plugin was the research recommendation), the organisation id becomes the tenant id and this is the one function to change.

## Proof

`pnpm smoke` creates a second tenant and asserts it cannot read the first tenant's records or collections and cannot insert a row carrying the first tenant's id.
