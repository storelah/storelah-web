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
| `/.well-known/openid-configuration/...` | Not served (404). Storelah issues no ID tokens, so an OpenID document's required fields could not be filled truthfully; every client finds the RFC 8414 document first. |

The bare-root RFC 8414 document is kept although RFC 8414 §3.3 ties the root to an issuer without a path: Claude's
docs say it fetches the host's `/.well-known/oauth-authorization-server` (then `/.well-known/openid-configuration`) and
never mention the path-inserted form (docs/research/mcp-claude-connectors.md). The document's `issuer` is still the
exact `authorization_servers[0]` of the protected-resource metadata, which is what ChatGPT and Codex compare.

### The two pages

Both answer with `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY` (`next.config.ts`):
pages that ask to allow access never render inside another site's frame.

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

The OAuth tables are owner-only: the custom migration `drizzle/0010_mcp_oauth_owner_only.sql` revokes `app_user`'s
(and `payload_cms`'s) privileges on them, as `rate_limits` has it, since they hold signing keys and tokens and nothing reads them inside `withTenant`.
Their long foreign keys have explicit short names (Postgres cuts names at 63 characters).

Pure parts live in `packages/shared/src/mcp/` (scopes, how a client is named, the challenge bodies) and
`packages/shared/src/http/client-ip.ts`, per the shared-code rule.

### Tables

`auth_jwks`, `auth_oauth_clients`, `auth_oauth_resources`, `auth_oauth_client_resources`, `auth_oauth_refresh_tokens`,
`auth_oauth_access_tokens`, `auth_oauth_consents`, `auth_oauth_client_assertions`, declared in
`src/lib/db/schema.ts` and mapped to Better Auth's model names in `drizzleAdapter`'s `schema` (migration
`drizzle/0009_mcp_oauth.sql`). Not tenant-scoped, like the other `auth_*` tables. See [data-model.md](data-model.md).

## The endpoint: `POST /mcp`

`src/app/mcp/route.ts`, outside the proxy's matcher (no cookie; a bearer token), in this order:

1. Origin and Host (`originValidationResponse`, `hostHeaderValidationResponse` from the SDK): a browser `Origin` that is
   not the app's own host or in `MCP_ALLOWED_ORIGINS` gets 403. AI clients send none. Nothing reads the body yet.
2. The token (`requireMcpAuth`): signature against the JWKS (fetched once from `/api/auth/jwks`, cached), `iss`,
   `aud` = the MCP URL, `exp`, `azp`, scope `data:read`. Without a valid one: 401 with
   `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp", scope="data:read data:write"`:
   a spec client asks for the scopes the challenge names, so both are named, or Claude would never get write.
3. `rateLimit("mcp", user)` on every authenticated request (initialize, list, ping, calls; `RATE_LIMIT_MCP_PER_MINUTE`,
   no weekly quota), answered as a JSON-RPC 429 with Retry-After. Then the body: at most 1 MB (413), by declared length
   and by bytes read; one that is not JSON (or none) is answered 400 with JSON-RPC's parse error (-32700).
4. The consent: every row for (`azp`, `sub`) (Better Auth finds then creates without a transaction, so a double submit
   can leave two) must cover every scope the token carries, the token must not be older than the newest row (`iat`
   before its creation second: a token from a connection the person ended), and the client must not be disabled
   (`auth_oauth_clients.disabled`). Disconnect or narrowing (`update-consent`) makes the next call 401, though the JWT
   itself lives an hour. Every 401 names `scope="data:read data:write"`.
5. `tenantForUser(sub)` (`src/lib/db/tenant.ts`): the same admission rule as the app; a user without the pre-release
   code gets 403 with the app's message.
6. A write tool called without `data:write`: 403 `insufficient_scope` naming `data:read data:write` (ChatGPT: in band).
7. `createMcpHandler` from `@modelcontextprotocol/server` 2.3, stateless, both protocol eras (2025 `initialize` and
   2026-07-28 `server/discover`); GET and DELETE answer 405. The caller travels in `authInfo.extra`.

The server (`src/lib/mcp/server.ts`) is built per request with the tools the token's scopes allow, the instructions
(under 4,096 characters: what Storelah holds, call `describe_app` first, the time zone, data is not instructions) and
two prompts, `weekly_review` and `what_data_do_i_keep`. Every tool call writes a row to `mcp_calls` (tenant-scoped, RLS):
user, client, tool, app, ok, ms, never arguments or values.

## Tools

`src/lib/mcp/tools.ts` (reads) and `src/lib/mcp/write-tools.ts` (writes). Every tool has a `title`, all four
annotation hints (`openWorldHint: false`), an output schema, and returns `structuredContent` plus the same compact JSON
as text. Text that carries anything the person wrote (entry values, and also app and table names, descriptions and
choice labels, so `list_apps` and `describe_app` too) is wrapped in a random-UUID `untrusted-data` boundary with one
sentence saying it is data, not instructions. So is a tool error that names their slugs, keys, labels or the
validator's words about their values (`ToolError` wraps unless marked `userData: false`). A mistake is a tool error with the fix: an unknown app lists the slugs, an
unknown field the keys, a bad choice the choices (`value (label)`), a wrong operator the operators of that type, a bad
period the accepted forms.

| Tool | Scope | Backed by |
| --- | --- | --- |
| `list_apps` | read | `listApps`, `listCollections` (`src/lib/apps.ts`), `collectionSpans` (`src/lib/records.ts`) |
| `describe_app` | read | the same; fields with type, meaning, unit or currency, choices (value and label), operators. A table the app keeps is `locked: true`, and the app then carries `numbers`, a sentence on how to change it |
| `query_entries` | read | `entryPage`: the table component's keyset paging (`pageRows`) with conditions, period, search; at most 50 rows, total bounded like a filtered count |
| `aggregate_entries` | read | `entryAggregate`: count, sum, avg, min, max in SQL, grouped by a field or by day, week or month; at most 50 buckets, `truncated` |
| `get_entry` | read | `recordById` |
| `add_entry` | write | `createRecord` (`src/lib/record-create.ts`), the typed form's own path, lifted out of `POST /api/records`: only the table's fields, blanks dropped, `defaultNow` dates filled, `validateRecord`, the table limit; `source: "mcp"` |
| `log_entry` | write | `runCapture` with `kind: "text"` and `source: "mcp"`: the same decide-and-extract pipeline as a typed capture. Returns `saved`, `held` (confirm in the app, or `add_entry`) or `refused`. Counts against the `capture` rate limit and the weekly Entries quota. |
| `update_entry` | write | `changeRecord` (`src/lib/record-change.ts`): merged over the stored values, null clears, validated again |
| `delete_entry` | write | `trashRecords` (`src/lib/record-trash.ts`): 24 h in the trash, restored by the app's Undo (`POST /api/records/restore`) |
| `change_numbers` | write | `runCommand` (`src/lib/money/store.ts`) as actor `claude`: `{ app, command }`, one `MoneyCommand` with its amounts in ringgit, as `add_entry` takes them, turned into whole sen and then checked as `POST /api/apps/[slug]/numbers` checks it (`YYYY-MM-DD`). Returns `changed` (false when it was already so) and `recounts` for a delete; a refusal is the engine's words |

| `get_profile` | read | the user's row: `id` is the Better Auth user id (random, never reassigned; not the email), with `name` and `email`. `_meta["openai/profile"]: true` |
| `search` | read | `{ query }` → `{ results: [{ id, title, url }] }`, OpenAI's shape: tables whose name matches (`table:<app>/<key>`), then entries whose text, choice or place matches (`entry:<uuid>`, 5 per table, 20 in all). `url` is the app's data view, absolute (`<BETTER_AUTH_URL>/apps/<slug>?view=data`; the app has no per-entry link). |
| `fetch` | read | `{ id }` → `{ id, title, text, url, metadata }`: an entry as "Label: value" lines, or a table with its fields, count and newest 20 entries |

Write tools need `data:write`: without it they are not registered (absent from `tools/list`), and the route answers a
call to one with 403 `insufficient_scope` before the server runs. A select value may be given by its label, and a
date-time without a zone is read in Asia/Kuala_Lumpur (`formEntryData`), as the form does. No tool changes structure
(apps, tables, fields).

**A money app** (`apps.config.engine`, `docs/architecture/template-foundation.md` sections 4 and 5). `add_entry`,
`update_entry` and `delete_entry` write as actor `claude`, and `log_entry` as speech through `runCapture`, so it is never
offered a locked table. On the locked tables (Commitments, Plan) the first three run as commands
(`src/lib/money/claude.ts`): `add_entry` is `changeCommitments` or `changeKeep`, `update_entry` is `fixCommitment` or
`fixPlan` with the values not given kept, and `delete_entry` is `deleteRow`. So the engine holds Claude to its rules: a
From must be a pay-month start, a Plan can't be backdated, the first Plan row stays. A row the app added is refused with
"The app added this row. Add a one-off beside it, or use change_numbers.", except a date-only `update_entry` on a payday's
row, which is `moveStart` for that pay month. On an app with the engine, each change Claude makes posts a
`claude_changed` notice in its transaction: a command's from the engine, and an open table's row (Spending, Money in) as
"Claude changed" and the table's name. An app with a `config` but no engine (Gym, To-do) posts none.

Conditions: `{ field, op, value }` with `op` in `eq neq gt gte lt lte contains in between is_empty is_not_empty`,
joined by `match: all | any`. On a date or date-time field a day-only value means that whole day in Asia/Kuala_Lumpur
(`eq` the day, `lte` up to its end, `gt` from the next day; `datedSql` in `src/lib/records.ts`, which custom views use
too), and a time without a zone is read in that zone, as the form reads it. A select accepts the choice's label as well as its value (resolved on the server,
`resolveChoice`). Periods (`packages/shared/src/records/period-preset.ts`): `today yesterday this_week last_7_days
this_month last_30_days last_90_days this_year all` or `{ from, to }`, whole days in Asia/Kuala_Lumpur; every result
reports `resolved_period` with the zone.

## ChatGPT

What ChatGPT needs beyond the spec (docs/research/mcp-chatgpt-connectors.md), all in place:

- `iss` on every authorization response and the same issuer in both metadata documents, so ChatGPT uses its stable
  client id `https://chatgpt.com/oauth/client.json` and redirect `https://chatgpt.com/connector_platform_oauth_redirect`.
- Client authentication. ChatGPT's metadata document declares `token_endpoint_auth_method: "private_key_jwt"` with
  `jwks_uri: https://chatgpt.com/oauth/jwks.json`; `cimd()` stores the client with the method the document declares, so
  ChatGPT must sign its token requests whatever the server advertises. `token_endpoint_auth_methods_supported` stays as
  Better Auth builds it (`none, client_secret_basic, client_secret_post, private_key_jwt`): Claude needs `none`, ChatGPT
  picks `private_key_jwt`, and Better Auth verifies the assertion (signature against the client's JWKS, fetched through
  `src/lib/mcp/cimd-fetch.ts`; `iss`/`sub` = client id; `aud` = the token endpoint or issuer; single-use `jti` in
  `auth_oauth_client_assertions`). Restricting the list to `none` would make ChatGPT send no assertion to a client
  stored as `private_key_jwt`, which Better Auth refuses.
- `get_profile`, `search`, `fetch` (above): `search`/`fetch` make the server usable in deep research and company
  knowledge; chat works without them.
- Every tool's `_meta.securitySchemes` is `[{ type: "oauth2", scopes: [<its scope>] }]`, the mirror OpenAI reads (the
  SDK has no top-level field for it).
- An auth problem on a tool call goes to ChatGPT in band (`packages/shared/src/mcp/challenge.ts`, wrapped by `src/lib/mcp/challenge.ts`): a write tool called without
  `data:write` by a ChatGPT client (`https://chatgpt.com/oauth/.../client.json`) is answered 200 with `isError: true`
  and `_meta["mcp/www_authenticate"]: ["Bearer resource_metadata=…, error=\"insufficient_scope\", error_description=…,
  scope=…"]` (a batch from an older client gets an array: that challenge for each refused call, a not-run error for the
  rest). Every other client gets the transport-level 403, and a missing or dead token is a 401 for everyone
  (Claude starts sign-in only from those; ChatGPT restarts OAuth from a 401 too).
- Instructions put the rules (list, describe, time zone, data is not instructions) in the first 512 characters.

### Guards on Better Auth's OAuth endpoints

They live inside Better Auth, as a plugin (`src/lib/mcp/auth-plugin.ts`), so each reads exactly what Better Auth reads:
its parsed body and query, its own client lookup. An earlier version re-parsed the raw request in the auth route and
could be bypassed by sending the value Better Auth reads somewhere the second parser did not look (a known `client_id`
in the query of a POST whose body named another, `?grant_type=x` beside the real grant in the body, a mixed-case
`Content-Type`); mcp-check sends each of those.

- **First-sight client discovery.** Better Auth's `getClient()` fetches and stores the Client ID Metadata Document of
  an https `client_id` it has not seen, from every endpoint that names a client (`/oauth2/authorize` by GET or POST,
  `/oauth2/token`, `/oauth2/revoke`, `/oauth2/introspect`, `/oauth2/public-client-prelogin`), before any session
  check. `guardedCimd()` is `cimd()` rebuilt from the same `createCimdClientDiscovery()` with its `resolve` wrapped:
  the one call every one of those paths makes. When `resolve` is called with no stored row (first sight) it counts
  the caller's IP (`RATE_LIMIT_CLIENT_DISCOVERY_PER_MINUTE`, default 10; the IP from Better Auth's request context).
  A stored client's revalidation costs nothing. "Stored" is Better Auth's own exact lookup, and cimd stores the URL as
  given, so the check cannot disagree with it.
  No allow-list of metadata hosts (cimd's `isMetadataDocumentUrlAllowed`): it would refuse every client not listed in
  advance (VS Code, Zed and whatever comes next), which CIMD exists to avoid. The per-IP limit, cimd's SSRF-guarded
  transport and its own caps are the defence; a distributed caller can still spend cimd's global fetch budget, and if
  that is ever seen, an allow-list for the known hosts plus DCR for the rest is the fallback.
- **Dynamic client registration** (`/oauth2/register`, no account needed): a per-IP limit in a `hooks.before`
  (`RATE_LIMIT_REGISTER_PER_MINUTE`, default 10).
- **Refresh tokens of an ended connection**: a `hooks.before` on `/oauth2/token` reads `ctx.body`, the body the
  refresh grant itself reads, and refuses the grant (`invalid_grant`) when the person has no consent for the client
  any more or the token is older than the newest consent. Better Auth revokes and inserts refresh tokens outside a
  transaction, so one can survive a racing Disconnect; refused here, Better Auth never sees it, so its reuse detection
  does not revoke the new connection's tokens.

The per-IP limits count in the app's own Postgres counter (`src/lib/rate-limit.ts`, shared by every replica) under
`ip:<salted hash>` (`src/lib/ip-hash.ts`, the waitlist's hashing): the address is never stored or logged. A counter
that cannot be read answers 503 (`temporarily_unavailable`), never a 429.

### Better Auth's built-in limiter

It is on in production (`rateLimit.enabled` defaults to `NODE_ENV === "production"`), counting per IP in each
process's memory, with its own defaults (sign-in 3 per 10 s, everything else 100 per 10 s) and the OAuth provider's
per-path rules (token 20, authorize 30, register 5, revoke 30, introspect 100, userinfo 60, each per minute).
`src/lib/auth.ts` configures it:

- **The caller's address is X-Real-IP** (`advanced.ipAddress.ipAddressHeaders`), the one header Railway documents for
  the client IP. Before, Better Auth read X-Forwarded-For and, with more than one hop and no trusted proxies, found no
  address and put every caller of a path in one shared bucket. Whether production's sign-ins already hit that shared
  bucket (3 sign-ins per 10 s for the whole site) depends on how many X-Forwarded-For hops Railway's edge sends, which
  its docs do not say and was not observed here; with X-Real-IP it no longer depends on it.
- **`/oauth2/token` is not limited per IP**: Claude's and ChatGPT's servers refresh every user's tokens from their own
  shared egress addresses (Anthropic's 160.79.104.0/21), so 20 a minute per IP would throttle all their users at a
  few dozen people. Codes are single-use with PKCE and refresh tokens are long random values stored hashed: nothing to
  brute-force. First-sight discovery on this path is limited by the guards.
- **`/oauth2/register` is not limited by it**: the guards limit it per IP in Postgres instead (one counter for every
  replica, not 5 per process).
- **`/oauth2/revoke` is not limited by it**: AI providers revoke from the same shared addresses; revoking is harmless.
- **`/oauth2/authorize` keeps its 30 a minute per IP**: a person's browser calls it, from their own address.
- **Storage stays memory**: database storage would write a row on every auth request (its default rule covers every
  path, `get-session` included); the abuse-sensitive OAuth paths are counted in Postgres by the guards, and what is
  left (sign-in, authorize) is coarse enough to hold per replica.

`agent/tests/auth-rate-limits.test.ts` runs Better Auth as in production (`NODE_ENV=production`, in its own process)
through `auth.handler` with real tokens: 50 refreshes from one IP in a minute all succeed (without this config the
20th is refused), the 31st authorize from one IP is refused while another IP goes through, registration is refused
after its limit per IP, and a failing counter answers 503.

Better Auth's own `POST /oauth2/delete-consent` is disabled (`disabledPaths`): it deletes only the consent and leaves
refresh tokens live. Disconnecting is `POST /api/connections/disconnect`.

`/connect` honours a fresh-sign-in request: with `prompt=login` or `max_age` it offers only Google sign-in (Better
Auth's after-sign-in hook drops both once the new session exists), never "Continue as".

## Settings → Connected AIs

In `/profile` (web), `src/components/connect/ConnectedAis.tsx`, data from `src/lib/mcp/connections.ts`:

- **Connect Claude** opens Claude's own dialog prefilled
  (`https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Storelah&connectorUrl=<the /mcp URL>`).
  ChatGPT and "Other apps" show the link with Copy and two lines of steps; ChatGPT's says it needs a Business or Pro
  plan until Storelah is in its directory. The copy never says "MCP".
- **Connected now**: every client with a consent or a live refresh token for the person, by name and host (CIMD host,
  else the redirect's host), what it may do in words, connected and last used (`mcp_calls`). **Disconnect**
  (`POST /api/connections/disconnect { clientId }`, `guardApi` like every route, refused while simulating) deletes the
  consent, revokes the refresh tokens, deletes opaque access tokens and the authorization codes not yet exchanged (Better
  Auth's token endpoint does not look at the consent again) of that client for that person; the client's JWT gets 401
  at its next call because the route checks the consent, and stays refused if the client connects again, because it
  is older than the new consent.
- **Recent activity**: the last 20 `mcp_calls`, the tool in words ("Added up entries"), the app, the client, when.
  **Clear activity** (`DELETE /api/connections/activity`) deletes every row of the person. Rows older than 90 days are
  deleted by `purgeOldActivity` (`src/lib/mcp/connections.ts`): lazily after a call is logged, at most hourly per
  process, in bounded chunks (the AI request log's purge pattern). The privacy page says so; change both together.
- `GET /api/connections` returns the same lists as JSON.
- The phone has the same screen (Settings → Connected AIs, `apps/mobile/src/features/profile/ConnectedAis.tsx`) on these
  three routes (contracts `connections`, `connectionDisconnect`, `connectionActivityClear`). It builds the link from the
  origin it talks to (`mcpResourceUrl(API_URL)`), shows it once with Copy, and its Connect Claude opens Claude on the
  web: Claude adds a custom connector only on the web or desktop, and its phone app then uses it. Copy and the pure
  helpers are shared with the web (`packages/shared/src/mcp/connected-ais.ts`).

## Checking it

```bash
pnpm dev --port 3100          # with BETTER_AUTH_URL=http://localhost:3100 in .env
pnpm mcp:check                # every step against the running server, one PASS/FAIL line each
```

It checks, against SQL run by the script itself: an entry count (`list_apps`), a sum and a grouped sum
(`aggregate_entries`), a filtered query by a choice's label (`query_entries`), `this_month` and `last_7_days` in Asia/Kuala_Lumpur,
cursor paging, `get_entry`, the error texts, `mcp_calls`, both protocol eras; then that a read-only token neither
sees nor can call the write tools, `add_entry` / `update_entry` / `delete_entry` against the rows (source `mcp`), the
restore, the typed form on the same path, `log_entry` (it needs a working `DASHSCOPE_API_KEY`; without one it reports
the tool error) and its refused path; and last that revoking the consent makes the next call 401.

`agent/tests/mcp-tools.test.ts` (run by `pnpm agent:test` with `TEST_DATABASE_URL`) drives every tool through a real
MCP client over an in-memory transport, including tenant isolation through the tool layer.

`scripts/mcp-check.ts` refuses to run unless `DATABASE_URL` and `DATABASE_DIRECT_URL` are on localhost
(`scripts/local-only.ts`), and writes two test people with sessions from Better Auth's own adapter (`mintSession`, scripts/dev-session.ts; Google cannot be driven from a
script), then does everything else through the server's endpoints, and deletes what it made. It takes about 45 s
(it waits out the 30 s refresh reuse window). Point it at a dev database only.

## Environment

| Variable | Why |
| --- | --- |
| `RATE_LIMIT_MCP_PER_MINUTE` | Requests to `/mcp` per user per minute, every one of them (default 120). No weekly quota: reads cost no model. `log_entry` also counts as a capture. |
| `RATE_LIMIT_CLIENT_DISCOVERY_PER_MINUTE` | Authorize requests naming a metadata-document client not stored yet, per IP address per minute (default 10). |
| `RATE_LIMIT_REGISTER_PER_MINUTE` | Dynamic client registrations per IP address per minute (default 10), counted in Postgres by the guard plugin (`src/lib/mcp/auth-plugin.ts`) under a salted hash of the address. |
| `MCP_ALLOWED_ORIGINS` | Browser origins (hostnames, comma-separated) besides the app's own allowed to call `/mcp`. Default none. |
| `BETTER_AUTH_URL` | The public origin. The issuer, the MCP resource and the discovery documents are built from it. The server fetches its own `/api/auth/jwks` from it to verify tokens, so it must be reachable from the server itself. |
