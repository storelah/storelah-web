-- Payload CMS (the admin dashboard at /admin) lives in its own schema, "payload", and connects as its own role,
-- "payload_cms" (src/payload.config.ts sets role=payload_cms on every connection it opens). That role owns the
-- payload schema and has NO privileges on the app's tables in "public": even a bug or a compromise in the admin
-- dashboard cannot read or change users' apps, entries or captures. Payload's own migrations run as that role too.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'payload_cms') THEN
    CREATE ROLE payload_cms NOLOGIN;
  END IF;
END
$$;
--> statement-breakpoint
-- The app's own login may switch into payload_cms (that is how Payload connects), but not the other way round.
GRANT payload_cms TO CURRENT_USER;
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS payload AUTHORIZATION payload_cms;
--> statement-breakpoint
-- No access to the app's data: revoke anything PUBLIC would otherwise hand down, schema and tables alike.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM payload_cms;
--> statement-breakpoint
-- The app reads (and may add to) Payload-owned data such as model prices: tables payload_cms creates are readable and
-- writable by the app's login, never the reverse.
DO $$
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA payload TO %I', current_user);
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE payload_cms IN SCHEMA payload GRANT SELECT, INSERT, UPDATE ON TABLES TO %I', current_user);
  EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE payload_cms IN SCHEMA payload GRANT USAGE, SELECT ON SEQUENCES TO %I', current_user);
END
$$;
