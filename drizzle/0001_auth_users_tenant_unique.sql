-- One user, one tenant (schema.ts, authUsers.tenantId). Its own migration, not part of the baseline, so a database
-- migrated with the old 0000-0030 chain can adopt the baseline as-is and take only this change.
--
-- Guarded: databases that ran the first version of the baseline (which still carried this constraint) already have it.
-- Fails with a unique violation when two users share a tenant; scripts/migrate.ts checks for that first and stops with
-- the remedy (scripts/split-shared-tenants.ts) before this runs.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'auth_users_tenant_id_unique' AND conrelid = 'public.auth_users'::regclass
  ) THEN
    ALTER TABLE "auth_users" ADD CONSTRAINT "auth_users_tenant_id_unique" UNIQUE("tenant_id");
  END IF;
END
$$;
