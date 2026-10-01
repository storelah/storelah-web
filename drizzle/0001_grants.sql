-- app_user is the role the application runs queries as (see src/lib/db/client.ts withTenant).
-- It is NOT a superuser and does not bypass RLS, so the policies in 0000_init.sql apply to it.
ALTER ROLE "app_user" NOBYPASSRLS NOLOGIN;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO "app_user";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "app_user";--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "app_user";--> statement-breakpoint
-- The connecting user must be allowed to SET ROLE app_user inside a transaction.
GRANT "app_user" TO CURRENT_USER;
