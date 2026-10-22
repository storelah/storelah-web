-- Custom SQL migration (drizzle-kit generate --custom): grants are not in schema.ts. The OAuth tables of 0009 hold
-- signing keys (auth_jwks), token hashes, consents and clients; like rate_limits they are read and written only on the
-- owner connection (Better Auth, the /mcp route, src/lib/mcp/connections.ts and auth-guards.ts), never inside
-- withTenant. The default privileges in 0000_baseline hand every new table to app_user, so take them back. REVOKE of a
-- privilege not held is a no-op, so this is safe to run on any database 0009 reached.
REVOKE ALL ON "auth_jwks", "auth_oauth_clients", "auth_oauth_resources", "auth_oauth_client_resources", "auth_oauth_refresh_tokens", "auth_oauth_access_tokens", "auth_oauth_consents", "auth_oauth_client_assertions" FROM "app_user";--> statement-breakpoint
REVOKE ALL ON "auth_jwks", "auth_oauth_clients", "auth_oauth_resources", "auth_oauth_client_resources", "auth_oauth_refresh_tokens", "auth_oauth_access_tokens", "auth_oauth_consents", "auth_oauth_client_assertions" FROM payload_cms;
