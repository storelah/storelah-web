-- The Unsaved count (src/lib/apps.ts unsavedCount: the Expo app's red dot on Notifications, sent with every first page
-- of GET /api/captures) counts one tenant's held captures. Partial, so the index holds only the captures waiting on the
-- person and stays small. Guarded, so a database that already has it is left as it is.
CREATE INDEX IF NOT EXISTS "captures_tenant_unsaved" ON "captures" USING btree ("tenant_id") WHERE status = 'needs_confirmation';
