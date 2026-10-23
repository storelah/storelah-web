# Plan: the MCP layer (your data, readable by every AI)

Status: shipped in PR #70 (merged 2026-10-23), after six research passes; what was built is in [mcp.md](../architecture/mcp.md). Positioning depends on it ([positioning.md](../business/marketing/positioning.md)).

One remote MCP server at `https://www.storelah.com/mcp`. A person connects it once from Claude, ChatGPT or another MCP client, signs in with their Storelah account, and that AI can read and, with permission, add to their own apps, tables and entries. Client by client: [mcp-supported-platforms.md](mcp-supported-platforms.md).

Research behind every decision below (primary sources, with links):

| File | Covers |
| --- | --- |
| [mcp-better-auth.md](../research/mcp-better-auth.md) | Better Auth 1.7.12 MCP plugin, read at the source tag |
| [mcp-sdk-and-auth-spec.md](../research/mcp-sdk-and-auth-spec.md) | MCP TypeScript SDK v2 and the authorization spec 2025-03-26 to 2026-07-28 |
| [mcp-claude-connectors.md](../research/mcp-claude-connectors.md) | Claude connectors, Claude Code, directory submission |
| [mcp-chatgpt-connectors.md](../research/mcp-chatgpt-connectors.md) | ChatGPT and Codex |
| [mcp-other-clients.md](../research/mcp-other-clients.md) | Gemini, Cursor, VS Code, Zed, Perplexity, Qwen and 15 more |
| [mcp-tool-design.md](../research/mcp-tool-design.md) | Tool design in Notion, Supabase, Neon, Airtable, GA, Stripe, Todoist, Cloudflare |

## Why it is a thin layer

The data layer is already shaped for a model. Every user's tables are rows (schema as data), every field carries a one-line description written for a model, RLS isolates tenants inside `withTenant`, and every read in `src/lib/records.ts` is bounded (50 rows, 50 buckets). The MCP layer is OAuth in front and those functions behind. It adds no new data path.

## Architecture

```text
Claude / ChatGPT / Claude Code / Cursor / Gemini CLI …
   │ POST https://www.storelah.com/mcp   Authorization: Bearer <JWT>
   ▼
src/app/mcp/route.ts
   1. Origin + Host validation (spec MUST; the SDK handler does none)
   2. requireMcpAuth(auth, …, { resource })   → 401 + WWW-Authenticate: Bearer resource_metadata=… when missing/invalid
   3. tenantForUser(claims.sub)               → refuse if not admitted (pre-release gate)
   4. rate limit "mcp" per user
   5. handler.fetch(request, { authInfo })    → @modelcontextprotocol/server v2, stateless, legacy accepted
   ▼
tools → withTenant(tenantId) → src/lib/apps.ts, records.ts, record-create.ts, record-change.ts, record-trash.ts, ingest
```

### Discovery and OAuth endpoints

Better Auth's issuer is `https://www.storelah.com/api/auth` (base URL including the base path). Its endpoints live under it: `/oauth2/authorize`, `/oauth2/token`, `/oauth2/register`, `/oauth2/consent`, `/oauth2/userinfo`, `/jwks`.

The plugin serves the discovery documents from `onRequest` hooks that match **root** paths, which the `/api/auth/[...all]` route never receives. Root route handlers forward them to `auth.handler(request)`:

| Path | Why |
| --- | --- |
| `/.well-known/oauth-protected-resource/mcp` (and `/.well-known/oauth-protected-resource`) | RFC 9728; `requireMcpAuth`'s 401 points here |
| `/.well-known/oauth-authorization-server/api/auth` | RFC 8414 path-inserted form; first URL every client probes for an issuer with a path |
| `/.well-known/oauth-authorization-server` (bare root) | Claude fetches the AS metadata at the host root (Claude connector docs). Built: no OpenID document is served (no ID tokens; the spec's first probe always answers), see architecture/mcp.md |

The `/mcp` route sits outside `src/proxy.ts`'s matcher, so the cookie gate never answers it. The well-known paths are outside it too.

### Decisions

| Decision | Choice | Source |
| --- | --- | --- |
| Server location | Inside the Next.js app, same Railway service | one deploy, one `withTenant` |
| Transport | `createMcpHandler` from `@modelcontextprotocol/server` 2.3.x, POST only (GET and DELETE answer 405), stateless | SDK v2 docs; POST-only is spec-compliant |
| Protocol versions | SDK default `legacy: "stateless"`. Never `"reject"`: claude.ai, Desktop and ChatGPT still open with `initialize` | spec compatibility matrix; Claude connector docs |
| Auth provider | `jwt({ disableSettingJwtHeader: true })` + `mcp()` + `cimd()`, `disabledPaths: ["/token"]` on `betterAuth()` | Better Auth JWT and MCP docs at 1.7.12 |
| Versions | `better-auth`, `@better-auth/core`, `@better-auth/expo` from 1.7.7 to 1.7.12 together; add `@better-auth/mcp` and `@better-auth/cimd` 1.7.12 | pinned packages must move as one |
| `mcp()` options | `resource: <PUBLIC_BASE_URL>/mcp`, `loginPage: "/connect"`, `consentPage: "/connect/consent"`, `scopes: ["data:read","data:write","offline_access"]`, `grantTypes: ["authorization_code","refresh_token"]`, `allowDynamicClientRegistration: true`, `allowUnauthenticatedClientRegistration: true`, `clientRegistrationDefaultApplicationType: "infer"` | `scopes` replaces the defaults; `infer` lets Cursor and older Claude Code register loopback callbacks |
| Client identity | CIMD first (Claude, Claude Code, VS Code, Zed, ChatGPT), DCR as the fallback (Gemini CLI and app, Antigravity, Cursor, Perplexity, Mistral, Raycast, Qwen Code) | DCR is the common denominator; CIMD-only breaks nine clients |
| Scopes advertised | `data:read data:write` in the protected-resource metadata and the 401; `offline_access` only in the authorization-server metadata | spec: servers SHOULD NOT list `offline_access`; Claude appends it itself |
| Tokens | Access JWT 1 h, audience `<base>/mcp`, `sub` = user id. Refresh 30 d, rotated every use, 30 s reuse window. `invalid_grant` when dead | plugin defaults, confirmed in source |
| Token verification | `requireMcpAuth` checks signature (JWKS fetched once from `/api/auth/jwks`, cached), `iss`, `aud`, `exp`, `azp`. Railway must reach its own public URL | Better Auth source |
| Redirect URIs | No allow-list needed: CIMD and DCR clients bring their own; loopback ports are ignored on match | Better Auth source |
| Tenant | `tenantForUser(userId)` in `src/lib/db/tenant.ts`: same admitted check and `ensureWorkspace` as `currentTenantId()`, no cookie, no simulation | |
| Time zone | `Asia/Kuala_Lumpur` (`APP_TZ`) in server instructions and every date result | same as the app |
| Result size | ≤ 50 rows or buckets per call with a cursor; compact JSON | Claude: ~150k chars, 240 s; Claude Code: 25k tokens |
| Production host | `https://www.storelah.com/mcp`. The bare `storelah.com` answers 308 to `www`, and Claude drops `Authorization` on a cross-host redirect, so every client and the Add-to-Claude button must use the `www` URL. Production `BETTER_AUTH_URL` is `https://www.storelah.com` (read from Google's `redirect_uri`, 2026-10-23), so the issuer and resource already match | Claude connector docs; checked live |
| Network | `/mcp` must answer directly (no 3xx to another host drops `Authorization`), needs an IPv4 A record, OAuth endpoints under 10 s | Claude connector docs |

### Database

Eight tables from the plugins, declared in `src/lib/db/schema.ts` and migrated with drizzle-kit like the `auth_*` tables (prefix `auth_oauth_*`, `auth_jwks`): `oauthClient`, `oauthResource`, `oauthClientResource`, `oauthAccessToken`, `oauthRefreshToken`, `oauthConsent`, `oauthClientAssertion`, `jwks`. Not tenant-scoped (they hang off the user, like `auth_sessions`).

One tenant-scoped table under RLS, `mcp_calls`: `tenant_id`, `user_id`, `client_id`, `tool`, `app_slug`, `ok`, `ms`, `created_at`. It feeds the Connected AIs activity list and the audit's metrics (connected users, calls per user per week). `records.source` takes the new value `mcp` (free text, no migration).

## Tools

Nine tools, all with `title`, all four annotation hints set explicitly, `openWorldHint: false`, descriptions that say what the tool does and when to use it and nothing about how the model should behave (a directory rejection reason). Results return `structuredContent` with an `outputSchema` plus the same JSON as compact text. Text that contains entry values is wrapped in a random-UUID boundary with one sentence saying the content is the person's data, not instructions. Errors are tool errors that carry the fix: unknown app lists the slugs, unknown field lists the keys, bad choice lists the choices.

### Read (`data:read`)

| Tool | Input | Returns |
| --- | --- | --- |
| `list_apps` | none | per app: slug, name, description; per table: key, label, `entry_count`, oldest and newest `occurred_at` |
| `describe_app` | `app` | per table and field: key, label, type, description (the field context), unit, currency, select choices with value and label, the operators the type accepts, which field is the date |
| `query_entries` | `app`, `table`, `filter: { match: all\|any, conditions: [{field, op, value}] }` with `op` in `eq neq gt gte lt lte contains in between is_empty is_not_empty`, `period` (`today yesterday this_week last_7_days this_month last_30_days last_90_days this_year all` or `{from,to}`), `search`, `fields[]`, `sort`, `cursor`, `limit` (20, max 50) | `rows` (id, seq, occurred_at, values by key), `next_cursor`, `has_more`, `total`, `applied_filters`, `resolved_period` with time zone, `notices[]` |
| `aggregate_entries` | `app`, `table`, `metrics: [{fn: count\|sum\|avg\|min\|max, field?}]`, `group_by` (field key or `day week month`), `period`, `filter` | buckets with label, values, count; a `total` row; unit or currency; `resolved_period`; `truncated` |
| `get_entry` | `id` | app, table, id, seq, occurred_at, values with labels |

A select condition accepts the choice's label as well as its value and resolves it on the server.

### Write (`data:write`; hidden from `tools/list` without the scope, refused with a scope error if called anyway)

| Tool | Backed by | Hints |
| --- | --- | --- |
| `add_entry` (`app`, `table`, `values`) | new `src/lib/record-create.ts`, lifted out of `POST /api/records` so the form and the tool share one path: `givenValues`, `defaultNow`, `validateRecord`, `tableRoomError`, insert with `source: "mcp"` | not destructive, not idempotent |
| `log_entry` (`text`) | `runCapture` with `kind: "text"`: the same decide-and-extract pipeline as a typed capture | returns `saved`, `held` or `refused`, the table, the values |
| `update_entry` (`id`, `values`) | `changeRecord` | destructive, idempotent |
| `delete_entry` (`id`) | `trashRecords` (24 h trash, restorable in the app; the description says so) | destructive, idempotent |

No schema-changing tools (new table, new column) over MCP.

### Prompts and instructions

Server `instructions` (under 4,096 characters; Claude Code cuts there): what Storelah holds, call `describe_app` before querying, the time zone, report numbers as returned. Prompts `weekly_review` and `what_do_i_track`.

## The app side

- **`/connect`** (the plugin's `loginPage`): "Sign in to connect Claude" (the client's name) with the existing Google and Apple buttons. The sign-in carries the signed OAuth query so the flow resumes after Google returns.
- **`/connect/consent`** (the `consentPage`): verifies the signed query server-side (`verifyOAuthQueryParams`), names the client by its CIMD host (`claude.ai`, `chatgpt.com`) or its registered name with the redirect hostname, lists what it may do in plain words ("Read your apps and entries", "Add and change entries"), Allow or Cancel, then `POST /api/auth/oauth2/consent`. A user who is not admitted is refused here with the same message as the app.
- **Settings → Connected AIs** in `/profile`: an "Add to Claude" button that opens Claude's prefilled dialog (`https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Storelah&connectorUrl=<url>`), copy-the-URL steps for ChatGPT and others, the list of connected clients (from consents and live refresh tokens) with Disconnect (revokes consent and tokens), and recent activity from `mcp_calls`. User copy says "Connect Claude", never "MCP".

## Security

- Tools never take a tenant id; it comes from the verified token's `sub`. RLS is the boundary.
- Audience-bound tokens; a token for another resource is refused.
- Origin and Host validation on `/mcp`.
- Rate limit per user on tool calls, separate from capture limits.
- Entry values are returned as data, wrapped, never as instructions.
- No tokens in query strings, ever.

## Delivery

Built in one branch, one PR, in this order. Each step ends with its checks green before the next starts.

| Step | Scope | Proof |
| --- | --- | --- |
| 1. OAuth server | Upgrade Better Auth, add plugins, eight tables and migration, root well-known routes, `/connect`, `/connect/consent`, `tenantForUser` | `scripts/mcp-check.ts` runs the full flow against a dev server: discovery (all probe URLs), DCR register, sign-in, authorize with PKCE, consent, token, refresh, revoke; and CIMD with a real client metadata URL |
| 2. Read tools | `/mcp` route, five read tools, prompts, instructions, rate limit, `mcp_calls` | unit tests per tool on the test database; tenant isolation through the tool layer; the check script calls every tool and checks numbers against direct SQL |
| 3. Write tools | `record-create.ts` (form route switched to it), four write tools, scope hiding | tests: add, update, delete, restore; read token cannot see or call write tools |
| 4. ChatGPT | read-only `get_profile` tool (`_meta["openai/profile"]`, stable opaque id); `search` and `fetch` in OpenAI's fixed shapes for company knowledge and deep research; on a tool call without a valid token, `isError` plus `_meta["mcp/www_authenticate"]` as an array of challenge strings; `iss` on every authorization response so ChatGPT uses its stable client id and redirect; `token_endpoint_auth_methods_supported` checked so ChatGPT's CIMD client authenticates as a public client | check script covers them; ChatGPT itself needs a Business workspace or Pro account to test |
| 5. Connected AIs | Settings section, disconnect, activity | browser check at 390 px and desktop |
| 6. Real clients | Claude Code against the dev server, MCP Inspector | tool calls answered with real data |

**ChatGPT reach.** Custom MCP servers are open to Business, Enterprise and Edu (full) and Pro (read only), on the web only. Free, Go and Plus users can use a plugin only once it is published in OpenAI's directory, so for consumers the directory listing is the launch gate, not a convenience. Submission needs identity verification, a domain token at `/.well-known/openai-apps-challenge`, website, support, privacy and terms URLs, test cases, a demo video and a reviewer account. The privacy policy must list the categories of personal data entries can hold, and the activity log must be disclosed and clearable by the user.

Out of this branch, needs the owner: production deploy, adding the connector in claude.ai and ChatGPT against production, the Claude directory submission (privacy policy URL, support contact, icon, categories, example prompts, test account), the ChatGPT plugin submission.

## Gates before merge

`pnpm gate:web`, `pnpm agent:test` with `TEST_DATABASE_URL`, `pnpm db:check-isolation`, `pnpm build`, `scripts/mcp-check.ts` against a running server, a separate review agent, and the PR's CI (tests, checks, upgrade path, Claude review) green.
