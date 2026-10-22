CREATE TABLE "auth_jwks" (
	"id" text PRIMARY KEY NOT NULL,
	"public_key" text NOT NULL,
	"private_key" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone,
	"alg" text,
	"crv" text
);
--> statement-breakpoint
CREATE TABLE "auth_oauth_access_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text,
	"client_id" text NOT NULL,
	"session_id" text,
	"user_id" text,
	"reference_id" text,
	"authorization_code_id" text,
	"resources" text[],
	"requested_user_info_claims" text[],
	"refresh_id" text,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone,
	"revoked" timestamp with time zone,
	"confirmation" jsonb,
	"scopes" text[] NOT NULL,
	CONSTRAINT "auth_oauth_access_tokens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth_oauth_client_assertions" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_oauth_client_resources" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"resource_id" text NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "auth_oauth_clients" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"client_secret" text,
	"client_discovery_id" text,
	"disabled" boolean DEFAULT false,
	"skip_consent" boolean,
	"enable_end_session" boolean,
	"subject_type" text,
	"scopes" text[],
	"client_credentials_scopes" text[] DEFAULT '{}'::text[],
	"user_id" text,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone,
	"name" text,
	"uri" text,
	"icon" text,
	"contacts" text[],
	"tos" text,
	"policy" text,
	"software_id" text,
	"software_version" text,
	"software_statement" text,
	"redirect_uris" text[] NOT NULL,
	"post_logout_redirect_uris" text[],
	"backchannel_logout_uri" text,
	"backchannel_logout_session_required" boolean,
	"token_endpoint_auth_method" text,
	"application_type" text,
	"jwks" text,
	"jwks_uri" text,
	"grant_types" text[],
	"response_types" text[],
	"require_pkce" boolean,
	"dpop_bound_access_tokens" boolean DEFAULT false,
	"reference_id" text,
	"metadata" jsonb,
	CONSTRAINT "auth_oauth_clients_client_id_unique" UNIQUE("client_id")
);
--> statement-breakpoint
CREATE TABLE "auth_oauth_consents" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"user_id" text,
	"reference_id" text,
	"resources" text[],
	"requested_user_info_claims" text[],
	"scopes" text[] NOT NULL,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "auth_oauth_refresh_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"client_id" text NOT NULL,
	"session_id" text,
	"user_id" text NOT NULL,
	"reference_id" text,
	"authorization_code_id" text,
	"resources" text[],
	"requested_user_info_claims" text[],
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone,
	"revoked" timestamp with time zone,
	"rotated_at" timestamp with time zone,
	"rotation_replay_response" text,
	"rotation_replay_expires_at" timestamp with time zone,
	"auth_time" timestamp with time zone,
	"confirmation" jsonb,
	"scopes" text[] NOT NULL,
	CONSTRAINT "auth_oauth_refresh_tokens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth_oauth_resources" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"name" text NOT NULL,
	"access_token_ttl" integer,
	"refresh_token_ttl" integer,
	"signing_algorithm" text,
	"signing_key_id" text,
	"allowed_scopes" text[],
	"custom_claims" jsonb,
	"dpop_bound_access_tokens_required" boolean DEFAULT false,
	"disabled" boolean DEFAULT false,
	"created_at" timestamp with time zone,
	"updated_at" timestamp with time zone,
	"policy_version" integer DEFAULT 1,
	"metadata" jsonb,
	CONSTRAINT "auth_oauth_resources_identifier_unique" UNIQUE("identifier")
);
--> statement-breakpoint
CREATE TABLE "mcp_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"client_id" text NOT NULL,
	"tool" text NOT NULL,
	"app_slug" text,
	"ok" boolean NOT NULL,
	"ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcp_calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_oauth_access_tokens" ADD CONSTRAINT "auth_oauth_access_tokens_session_id_auth_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."auth_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_access_tokens" ADD CONSTRAINT "auth_oauth_access_tokens_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_access_tokens" ADD CONSTRAINT "auth_oauth_access_tokens_client_fk" FOREIGN KEY ("client_id") REFERENCES "public"."auth_oauth_clients"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_access_tokens" ADD CONSTRAINT "auth_oauth_access_tokens_refresh_fk" FOREIGN KEY ("refresh_id") REFERENCES "public"."auth_oauth_refresh_tokens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_client_resources" ADD CONSTRAINT "auth_oauth_client_resources_client_fk" FOREIGN KEY ("client_id") REFERENCES "public"."auth_oauth_clients"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_client_resources" ADD CONSTRAINT "auth_oauth_client_resources_resource_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."auth_oauth_resources"("identifier") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_clients" ADD CONSTRAINT "auth_oauth_clients_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_consents" ADD CONSTRAINT "auth_oauth_consents_client_id_auth_oauth_clients_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."auth_oauth_clients"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_consents" ADD CONSTRAINT "auth_oauth_consents_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_refresh_tokens" ADD CONSTRAINT "auth_oauth_refresh_tokens_session_id_auth_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."auth_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_refresh_tokens" ADD CONSTRAINT "auth_oauth_refresh_tokens_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_refresh_tokens" ADD CONSTRAINT "auth_oauth_refresh_tokens_client_fk" FOREIGN KEY ("client_id") REFERENCES "public"."auth_oauth_clients"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_calls" ADD CONSTRAINT "mcp_calls_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_calls" ADD CONSTRAINT "mcp_calls_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_oauth_access_tokens_client" ON "auth_oauth_access_tokens" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_access_tokens_session" ON "auth_oauth_access_tokens" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_access_tokens_user" ON "auth_oauth_access_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_access_tokens_code" ON "auth_oauth_access_tokens" USING btree ("authorization_code_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_access_tokens_refresh" ON "auth_oauth_access_tokens" USING btree ("refresh_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_client_resources_client" ON "auth_oauth_client_resources" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_client_resources_resource" ON "auth_oauth_client_resources" USING btree ("resource_id");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_oauth_client_resources_pair" ON "auth_oauth_client_resources" USING btree ("client_id","resource_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_clients_user" ON "auth_oauth_clients" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_consents_client" ON "auth_oauth_consents" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_consents_user" ON "auth_oauth_consents" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_refresh_tokens_client" ON "auth_oauth_refresh_tokens" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_refresh_tokens_session" ON "auth_oauth_refresh_tokens" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_refresh_tokens_user" ON "auth_oauth_refresh_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_refresh_tokens_code" ON "auth_oauth_refresh_tokens" USING btree ("authorization_code_id");--> statement-breakpoint
CREATE INDEX "mcp_calls_tenant_created" ON "mcp_calls" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE POLICY "mcp_calls_tenant_isolation" ON "mcp_calls" AS PERMISSIVE FOR ALL TO "app_user" USING (tenant_id = current_setting('app.tenant_id', true)::uuid) WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);--> statement-breakpoint
-- Hand-written. The OAuth tables hold signing keys (auth_jwks), token hashes, consents and clients; like rate_limits
-- they are read and written only on the owner connection (Better Auth, the /mcp route, src/lib/mcp/connections.ts),
-- never inside withTenant. The default privileges in 0000_baseline hand every new table to app_user, so take them back.
REVOKE ALL ON "auth_jwks", "auth_oauth_clients", "auth_oauth_resources", "auth_oauth_client_resources", "auth_oauth_refresh_tokens", "auth_oauth_access_tokens", "auth_oauth_consents", "auth_oauth_client_assertions" FROM "app_user";--> statement-breakpoint
REVOKE ALL ON "auth_jwks", "auth_oauth_clients", "auth_oauth_resources", "auth_oauth_client_resources", "auth_oauth_refresh_tokens", "auth_oauth_access_tokens", "auth_oauth_consents", "auth_oauth_client_assertions" FROM payload_cms;
