# The MCP layer: your data, readable by any AI

What is built (plan: [plans/mcp-layer.md](../plans/mcp-layer.md); research: `research/mcp-*.md`). An AI client
(Claude, Claude Code, ChatGPT, Cursor, Gemini CLI…) connects to `<BETTER_AUTH_URL>/mcp`, the person signs in with
their Storelah account and allows it, and the client can then read their apps and entries and, with permission, add
to them.

## OAuth: Better Auth is the authorization server

`src/lib/auth.ts` adds three plugins to the existing Better Auth (all pinned at 1.7.12 with `better-auth`,
`@better-auth/core` and `@better-auth/expo`):

| Plugin | Does |
| --- | --- |
| `jwt({ disableSettingJwtHeader: true })` | Signs the access tokens (EdDSA keys in `auth_jwks`, public at `/api/auth/jwks`). `disabledPaths: ["/token"]` turns off its session-token endpoint. |
| `mcp({...})` | The OAuth 2.1 provider: authorize, token, register (DCR), consent, revoke. Resource `<BETTER_AUTH_URL>/mcp`, scopes `data:read data:write offline_access`, grants `authorization_code refresh_token`, `clientRegistrationDefaultApplicationType: "infer"`. |
| `cimd({...})` | Accepts a client whose `client_id` is the https URL of its metadata document (Claude Code: `https://claude.ai/oauth/claude-code-client-metadata`). The transport is `src/lib/mcp/cimd-fetch.ts`. |

Issuer: `<BETTER_AUTH_URL>/api/auth`. Access tokens are JWTs for one hour with `aud` = the MCP URL, `sub` = the user
id, `azp` = the client, `scope`. Refresh tokens last 30 days and rotate on every use; a rotated token used again
within 30 s gets the same answer (a retry), after that it is `invalid_grant` and the whole family is revoked.

### Discovery

Root route handlers forward to `auth.handler`, because the plugins answer these from `onRequest` hooks that only a
request reaching Better Auth runs (`src/lib/mcp/discovery.ts`):

| URL | Answer |
| --- | --- |
| `/.well-known/oauth-protected-resource/mcp` (and without `/mcp`) | RFC 9728: `resource`, `authorization_servers: [issuer]`, `scopes_supported: [data:read, data:write]` |
| `/.well-known/oauth-authorization-server/api/auth` (and the bare root) | RFC 8414: endpoints, S256, `none`, `client_id_metadata_document_supported`, `offline_access`, `authorization_response_iss_parameter_supported` |
| `/.well-known/openid-configuration/api/auth` | The same RFC 8414 document. Storelah asks for no `openid` scope, so Better Auth has no OpenID document; this is the second URL the MCP spec has clients try. |

### The two pages

`loginPage` is `/connect`, `consentPage` is `/connect/consent`. Both live in the `(marketing)` route group: its layout
has no member gate and the proxy's matcher does not list them, so a person without a session (or without the
pre-release code) is never bounced to the landing page in the middle of connecting, and a signed-in person reaches them
too. Each checks the plugin's signed query server side (`verifyOAuthQueryParams`) before showing anything.

- `/connect`: "Continue with Google". `src/lib/connect-auth-client.ts` is a Better Auth client with
  `oauthProviderClient()`, which adds the page's signed query (`oauth_query`) to the sign-in request. Better Auth keeps
  it in the sign-in's state across Google's redirect, and when the callback sets the session cookie its `after` hook
  runs the authorization again: on to the consent page, or back to the AI app when it was allowed before. Someone
  already signed in gets "Continue as <name>".
- `/connect/consent`: names the client (a CIMD client by the host of its URL, a DCR client by its registered name and
  the redirect's host), lists what it may do in plain words, Allow or Cancel (`POST /api/auth/oauth2/consent`). The
  pre-release gate applies here: someone signed in without the code sees the app's own message and can only cancel.

Consent is stored per client and user (`auth_oauth_consents`); a second connection from the same client skips the page.

### Tables

`auth_jwks`, `auth_oauth_clients`, `auth_oauth_resources`, `auth_oauth_client_resources`, `auth_oauth_refresh_tokens`,
`auth_oauth_access_tokens`, `auth_oauth_consents`, `auth_oauth_client_assertions`, declared in
`src/lib/db/schema.ts` and mapped to Better Auth's model names in `drizzleAdapter`'s `schema` (migration
`drizzle/0009_mcp_oauth.sql`). Not tenant-scoped, like the other `auth_*` tables. See [data-model.md](data-model.md).

## Checking it

```bash
pnpm dev --port 3100          # with BETTER_AUTH_URL=http://localhost:3100 in .env
pnpm mcp:check                # every step against the running server, one PASS/FAIL line each
```

`scripts/mcp-check.ts` writes two test people with sessions straight into `auth_sessions` (Google cannot be driven
from a script), then does everything else through the server's endpoints, and deletes what it made. It takes about 45 s
(it waits out the 30 s refresh reuse window). Point it at a dev database only.

## Environment

| Variable | Why |
| --- | --- |
| `BETTER_AUTH_URL` | The public origin. The issuer, the MCP resource and the discovery documents are built from it. The server fetches its own `/api/auth/jwks` from it to verify tokens, so it must be reachable from the server itself. |
