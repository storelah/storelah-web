# Better Auth as the OAuth 2.1 provider for `/mcp`: what 1.7.12 actually does

Date: 2026-10-22. Checks the Better Auth claims in [docs/plans/mcp-layer.md](../plans/mcp-layer.md) against the docs at better-auth.com and the source at tag `v1.7.12` (commit `f4260a95cddc0a7640f57c37cf624de019df324f`, the commit npm `better-auth@1.7.12`, `@better-auth/mcp@1.7.12`, `@better-auth/cimd@1.7.12` and `@better-auth/oauth-provider@1.7.12` were cut from). Every claim below links to the doc page or the file at that commit. "Unverified" marks what I could not confirm from a primary source.

All GitHub links point at that commit.

## Corrections to the plan

1. **The two discovery documents do not work "as the plugin ships it" in this Next.js app.** Both the RFC 9728 document and the RFC 8414 path-inserted alias are served from `plugin.onRequest` hooks that compare the request's *absolute* pathname against root paths: `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server/api/auth` ([plugin.ts L203-L219](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/plugin.ts#L203-L219), [oauth.ts L280-L303](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L280-L303)). Those hooks only run for requests that reach `auth.handler`, and `src/app/api/auth/[...all]/route.ts` only receives `/api/auth/*`. A root request never gets there, so it 404s. The 401 that `requireMcpAuth` returns points Claude at exactly such a root URL: `resource_metadata="https://storelah.com/.well-known/oauth-protected-resource/mcp"` ([resource-challenge.ts L96-L109](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/resource-challenge.ts#L96-L109)). Phase 1 must ship root route handlers (see Q2), not "verify and maybe add a rewrite later". The only alias that works untouched is `/api/auth/.well-known/oauth-authorization-server`.
2. **The issuer is `https://storelah.com/api/auth`, not `https://storelah.com`.** `iss` in every access token and `issuer` in the metadata default to `ctx.context.baseURL`, which includes the base path ([token.ts L283](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/token.ts#L283), [metadata.ts L45](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/metadata.ts#L45), [api/index.ts L280](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/better-auth/src/api/index.ts#L280)). Clients derive the path-inserted discovery URL from it, hence correction 1. `authorization_servers` in the PRM is the same value ([plugin.ts L111](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/plugin.ts#L111)).
3. **Three more tables than the plan lists.** `mcp()` needs `oauthClient`, `oauthResource`, `oauthClientResource`, `oauthRefreshToken`, `oauthAccessToken`, `oauthConsent`, `oauthClientAssertion` ([schema.ts](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/schema.ts)) plus `jwks` from `jwt()` ([jwt/schema.ts](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/better-auth/src/plugins/jwt/schema.ts)). The plan omits `oauthResource` and `oauthClientResource`; `mcp()` seeds an `oauthResource` row for `https://storelah.com/mcp` at init and links every registered client to it ([plugin.ts L180-L186](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/plugin.ts#L180-L186), [oauth.ts L545-L547](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L545-L547)). The docs page lists five tables ([mcp.mdx L82](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/mcp.mdx#L82)); the source is authoritative.
4. **`scopes` replaces the defaults, it does not extend them.** `options.scopes ?? DEFAULT_OAUTH_SCOPES` ([oauth.ts L156](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L156)). The plan's `["data:read", "data:write", "offline_access"]` is right only because it spells out `offline_access`; without it no refresh token is issued ([token.ts L1148-L1152](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/token.ts#L1148-L1152)). The PRM `scopes_supported` strips `openid profile email phone address offline_access`, so it advertises exactly `data:read data:write` ([plugin.ts L18-L25, L96-L101](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/plugin.ts#L18-L25)).
5. **The access token is a JWT only when the client sends `resource`.** `isJwtAccessToken = audienceClaim && !opts.disableJwtPlugin`, and `audienceClaim` is empty when the token request omits `resource` ([token.ts L1153](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/token.ts#L1153), [resources.ts L323-L324](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/resources.ts#L323-L324)). Then the token is opaque, `requireMcpAuth` cannot verify it, and the client loops on 401. MCP 2026-07-28 clients (Claude, Claude Code, ChatGPT) send `resource`; a client that does not will not work with `requireMcpAuth`. The plan should say so in the supported-platforms doc.
6. **`requireMcpAuth` fetches the JWKS over HTTP, it is not "no network".** Default `jwksUrl` is `${baseURL}/jwks` = `https://storelah.com/api/auth/jwks`; the key set is cached in-process with a refetch cooldown ([require-mcp-auth.ts L111](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/require-mcp-auth.ts#L111), [core verify.ts L85-L105, L164-L168](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/core/src/oauth2/verify.ts#L85-L105)). "No DB hit per tool call" is true (unless the token is DPoP-bound, then the replay store writes to the DB). The Railway service must be able to fetch its own public URL.
7. **Upgrade touches three pinned packages, not one.** `package.json` pins `@better-auth/core` and `@better-auth/expo` at `1.7.7` while `better-auth` is `^1.7.7`. All three plus the new `@better-auth/mcp`, `@better-auth/cimd` must move to `1.7.12` together (the MCP package depends on `@better-auth/oauth-provider: workspace:^`, [mcp/package.json](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/package.json)). No breaking changes found between 1.7.7 and 1.7.12 for this app (Q9), but `drizzleAdapter` is now a re-export of `@better-auth/drizzle-adapter` ([adapters/drizzle-adapter/index.ts](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/better-auth/src/adapters/drizzle-adapter/index.ts)).
8. **The JWT plugin wants two extra settings in OAuth mode.** `disabledPaths: ["/token"]` on `betterAuth()` and `jwt({ disableSettingJwtHeader: true })`, marked MUST in the JWT docs ([jwt.mdx L222-L236](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/jwt.mdx#L222-L236)). `requireMcpAuth` separately refuses session JWTs by requiring the `azp` claim ([require-mcp-auth.ts L116-L118](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/require-mcp-auth.ts#L116-L118), [mcp CHANGELOG 1.7.12](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/CHANGELOG.md)).
9. **The consent page is a different contract than the plan assumes.** The plugin redirects to `consentPage?<every authorize param>&exp=…&ba_iat=…&ba_param=…&sig=…`; the page must verify that signed query server-side with `verifyOAuthQueryParams(query, (await auth.$context).secret)`, look the client up itself to show its name, then `POST /api/auth/oauth2/consent` with `{ accept, scope?, oauth_query }` and follow the returned `{ redirect: true, url }` (Q5). The denial path still redirects back to the client with `error=access_denied` and `iss`.
10. **Claude Code's CIMD document registers port-less loopback URIs.** `https://claude.ai/oauth/claude-code-client-metadata` lists `http://localhost/callback` and `http://127.0.0.1/callback` (fetched 2026-10-22). Better Auth matches a requested `http://127.0.0.1:<port>/callback` by stripping the port on both sides, so this works without `validateRedirectUri` (Q6).
11. **ChatGPT's CIMD document uses `private_key_jwt`, not `none`.** `https://chatgpt.com/oauth/client.json` declares `token_endpoint_auth_method: "private_key_jwt"`, `jwks_uri: https://chatgpt.com/oauth/jwks.json`, `RS256`. Better Auth accepts this for CIMD clients (same-origin `jwks_uri`, RS256 in the supported list), and it is why `oauthClientAssertion` must exist (Q7, Q4).
12. **DCR fallback needs `clientRegistrationDefaultApplicationType: "infer"` too.** Cursor and older Claude Code releases omit `application_type` and register loopback or custom-scheme callbacks, which the `web` default rejects ([mcp.mdx L159-L170](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/mcp.mdx#L159-L170)). The plan lists only the two `allow…` flags.
13. **`grant_types_supported` advertises `client_credentials` by default.** Harmless (fail-closed, needs admin-assigned scopes) but set `grantTypes: ["authorization_code", "refresh_token"]` to keep the metadata honest ([oauth.ts L226](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L226)).

Everything else the plan says about Better Auth checks out: PKCE S256 only, `iss` on authorization responses, 1 h access / 30 d refresh defaults, rotation on every refresh, `invalid_grant` for a dead refresh token, `invalid_client` for an unknown client, CIMD advertising `client_id_metadata_document_supported: true` and `none`.

## 1. Packages, imports, `mcp()` options, token format

Install: `@better-auth/mcp @better-auth/cimd @modelcontextprotocol/server zod` ([mcp.mdx L23-L25](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/mcp.mdx#L23-L25)). `@modelcontextprotocol/server` is at 2.3.1 on npm today.

```ts
import { jwt } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
```

`@better-auth/mcp` exports exactly `mcp`, `requireMcpAuth`, `createMcpProtectedRequestHandler` and their option types ([index.ts](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/index.ts)). `mcp()` is `oauthProvider()` with MCP defaults; do not register `oauthProvider()` as well ([mcp.mdx L58-L60](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/mcp.mdx#L58-L60)).

`McpOptions extends OAuthOptions<Scope[]>` plus `resource` ([plugin.ts L31-L57](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/plugin.ts#L31-L57)). Options relevant to the plan, all flat (no `oidcConfig`):

| Option | Type / default | Source |
| --- | --- | --- |
| `loginPage` | string, required | [types/index.ts L985](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/types/index.ts#L985) |
| `consentPage` | string, required | [types/index.ts L1014](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/types/index.ts#L1014) |
| `resource` | string, required. HTTPS, no query/fragment/credentials; `http` only on loopback | [handler.ts L68-L98](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/handler.ts#L68-L98) |
| `scopes` | `string[]`, default `["openid","profile","email","offline_access"]`, **replaces** the default | [oauth.ts L77-L82, L156](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L77-L82) |
| `allowDynamicClientRegistration` | boolean, default `false` | [oauth.ts L224](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L224) |
| `allowUnauthenticatedClientRegistration` | boolean, default `false` | [oauth.ts L223](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L223) |
| `clientRegistrationDefaultApplicationType` | `"web" \| "native" \| "infer"`, default `"web"` | [types/index.ts L904](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/types/index.ts#L904) |
| `accessTokenExpiresIn` | seconds, default `3600` | [oauth.ts L219](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L219) |
| `refreshTokenExpiresIn` | seconds, default `2592000` (30 d) | [oauth.ts L221](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L221) |
| `refreshTokenReuseInterval` | seconds; `mcp()` defaults it to `30`, `oauthProvider()` to `0` | [plugin.ts L171-L178](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/plugin.ts#L171-L178) |
| `codeExpiresIn` | seconds, default `600` | [oauth.ts L218](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L218) |
| `grantTypes` | default `["authorization_code","client_credentials","refresh_token"]` | [oauth.ts L226](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L226) |
| `validateRedirectUri` | `(uri, registeredUris, defaultResult) => boolean` | [types/index.ts L567](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/types/index.ts#L567) |
| `schema` | `InferOptionSchema<typeof schema>`: per-model `modelName` / `fields` overrides | [types/index.ts L503](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/types/index.ts#L503) |

Refresh rotation: a new refresh token is issued on every refresh; the old row gets `revoked`/`rotatedAt`; reuse inside `refreshTokenReuseInterval` replays the cached response, reuse after it invalidates the whole family ([token.ts L653-L691, L1910-L1938](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/token.ts#L653-L691); [oauth-provider.mdx L684-L700](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L684-L700)).

Access token format: a JWT (`typ` = access-token type, signed by the `jwt()` key) when the request named a `resource`; opaque otherwise ([token.ts L1153](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/token.ts#L1153); [oauth-provider.mdx L544-L545](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L544-L545)). Claims stamped by the server, which no hook can override ([token.ts L263-L292](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/token.ts#L263-L292)):

```ts
sub: user.id            // client.clientId only for client_credentials
aud: resource           // "https://storelah.com/mcp" (string, or array for several resources)
client_id: clientId     // RFC 9068 §2.2.3
azp: clientId
scope: "data:read offline_access"
sid: sessionId          // when issued from a session
iss: jwt.issuer ?? baseURL   // "https://storelah.com/api/auth"
iat, exp                 // exp = iat + accessTokenExpiresIn
jti: random 32 chars
cnf: { jkt }             // only for DPoP-bound tokens
```

The JWT plugin's own `expirationTime` (15 min) and `definePayload` do not apply here: `token.ts` passes its own `exp` and payload to `signJWT` ([token.ts L256, L263](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/token.ts#L256)). Default signing algorithm is EdDSA/Ed25519 ([jwt.mdx L446-L461](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/jwt.mdx#L446-L461)).

## 2. URL paths with base path `/api/auth`

Endpoints are `createAuthEndpoint` routes, so they live under the base path ([oauth.ts L356, L912, L1338, L1541, L754, L779](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L356); [jwt/index.ts L58, L109, L249](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/better-auth/src/plugins/jwt/index.ts#L58)):

| Purpose | URL |
| --- | --- |
| authorize | `https://storelah.com/api/auth/oauth2/authorize` |
| token | `https://storelah.com/api/auth/oauth2/token` |
| register (only when DCR on) | `https://storelah.com/api/auth/oauth2/register` |
| userinfo | `https://storelah.com/api/auth/oauth2/userinfo` |
| introspect / revoke / consent / continue | `/api/auth/oauth2/introspect`, `/revoke`, `/consent`, `/continue` |
| jwks | `https://storelah.com/api/auth/jwks` |
| RFC 8414, issuer-appended alias | `https://storelah.com/api/auth/.well-known/oauth-authorization-server` (a real endpoint, works today) |
| RFC 8414, path-inserted (what clients compute from `iss`) | `https://storelah.com/.well-known/oauth-authorization-server/api/auth` (**onRequest hook, root**) |
| OIDC discovery | `/api/auth/.well-known/openid-configuration`, only served when `scopes` includes `openid` ([oauth.ts L304-L306](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L304-L306)) |
| RFC 9728 | `https://storelah.com/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp` (**onRequest hook, root**) |

The metadata URLs are built from `baseURL` ([metadata.ts L39-L56](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/metadata.ts#L39-L56)):

```ts
const baseURL = ctx.context.baseURL;
issuer: validateIssuerUrl(opts?.jwt?.issuer ?? baseURL),
authorization_endpoint: `${baseURL}/oauth2/authorize`,
token_endpoint: `${baseURL}/oauth2/token`,
jwks_uri: ... `${baseURL}${opts?.jwks?.jwksPath ?? "/jwks"}`,
registration_endpoint: overrides?.dynamic_client_registration_supported ? `${baseURL}/oauth2/register` : undefined,
```

The root paths the hooks answer ([oauth.ts L280-L303](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L280-L303); [plugin.ts L203-L219](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/plugin.ts#L203-L219)):

```ts
// oauth-provider: issuerPath = "/api/auth"
const authServerMetadataPaths = new Set([
  `/.well-known/oauth-authorization-server${issuerPath}`,
  `${issuerPath}/.well-known/oauth-authorization-server`,
]);
// mcp: resourcePath = "/mcp"
const servedPaths = new Set([
  PROTECTED_RESOURCE_METADATA_PATH,                   // "/.well-known/oauth-protected-resource"
  `${PROTECTED_RESOURCE_METADATA_PATH}${resourcePath}`, // "/.well-known/oauth-protected-resource/mcp"
]);
```

**What Next.js needs.** The hooks run inside `auth.handler`, before better-call's base-path check (`handler: onRequest → processRequest`, and `processRequest` is what 404s a path outside `/api/auth`; `better-call@1.4.0/dist/router.mjs` L32-L35, L102-L105 in `node_modules/.pnpm`). better-auth's own `onRequest` wrapper calls each plugin's hook in order and returns the first response ([api/index.ts L297-L330](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/better-auth/src/api/index.ts#L297-L330)). So a root route handler that forwards the untouched request works:

```ts
// src/app/.well-known/oauth-protected-resource/[[...resource]]/route.ts
// src/app/.well-known/oauth-authorization-server/[[...issuer]]/route.ts
import { auth } from "@/lib/auth";
export const GET = (request: Request) => auth.handler(request);
export const HEAD = GET;
```

For the authorization-server document the docs also offer `oauthProviderAuthServerMetadata(auth)` from `@better-auth/oauth-provider` as the route body ([oauth-provider.mdx L917-L936](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L917-L936)). There is no equivalent helper for the protected-resource document; forwarding to `auth.handler` is the way, or hand-write the JSON (`{ resource, authorization_servers: [issuer], bearer_methods_supported: ["header"], dpop_signing_alg_values_supported: [...], scopes_supported: ["data:read","data:write"] }`, [plugin.ts L109-L123](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/plugin.ts#L109-L123)). Unverified: whether a `next.config.ts` rewrite from `/.well-known/...` to `/api/auth/.well-known/...` leaves `request.url` at the root path inside the route handler (Next 16 keeps the original in request meta `initURL` and a `rewrittenPathname` meta, `node_modules/next/dist/server/base-server.js` L963, but I did not trace which one `NextRequest.url` carries). If it rewrites `request.url`, the mcp hook sees `/api/auth/.well-known/oauth-protected-resource/mcp`, which is not in `servedPaths`, and 404s. Route handlers avoid the question. Unverified: that a folder literally named `.well-known` is routable in the App Router; it is common practice and the Next proxy docs special-case the path ([proxy.md L282](../../node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md)), so check with `curl` in phase 1.

`src/proxy.ts` leaves both out of the gate: `/.well-known/*` is not in the matcher and `/api/auth` is in `PUBLIC_API`, so `/api/auth/oauth2/token` without a cookie passes (`src/proxy.ts` L20, L75). The plan's `/mcp` placement is right for the same reason.

Metadata responses carry `Cache-Control: public, max-age=15, stale-while-revalidate=15, stale-if-error=86400` ([metadata.ts L215-L217](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/metadata.ts#L215-L217)).

## 3. `requireMcpAuth`

Signature ([require-mcp-auth.ts L78-L93](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/require-mcp-auth.ts#L78-L93)):

```ts
requireMcpAuth(
  auth,
  handler: (request: Request, accessTokenClaims: JWTPayload) => Awaitable<Response>,
  opts?: {
    resource?: string;       // default baseURL  → pass "https://storelah.com/mcp"
    issuer?: string;         // default baseURL  → "https://storelah.com/api/auth"
    jwksUrl?: string;        // default `${baseURL}/jwks`
    requiredScopes?: readonly string[];
    challengeScopes?: readonly string[];  // defaults to requiredScopes
    isScopeSatisfied?: (requiredScope, grantedScopes: ReadonlySet<string>) => boolean;
    dpop?: { proofMaxAgeSeconds?, signingAlgorithms?, replayStore? };
  },
): (req: Request) => Promise<Response>
```

What it checks: `Authorization: Bearer|DPoP <jwt>`; signature against the JWKS; `iss`; `aud` = `resource`; `exp`; required claim `azp` (rejects the JWT plugin's session tokens); `scope` claim contains every `requiredScopes` entry; DPoP proof when the token has `cnf` ([handler.ts L139-L158](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/handler.ts#L139-L158); [core verify.ts L529-L545, L695-L735](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/core/src/oauth2/verify.ts#L529-L545)). `pass resource` because the default is the base URL, which is not the MCP resource ([mcp.mdx L232](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/mcp.mdx#L232)).

Failure responses are JSON-RPC bodies with the challenge header ([handler.ts L100-L117](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/handler.ts#L100-L117); [resource-challenge.ts L178-L219](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/resource-challenge.ts#L178-L219)):

```http
HTTP/1.1 401
WWW-Authenticate: Bearer resource_metadata="https://storelah.com/.well-known/oauth-protected-resource/mcp", scope="data:read"
Content-Type: application/json

{"jsonrpc":"2.0","error":{"code":-32000,"message":"..."},"id":null}
```

`scope="..."` appears only when `challengeScopes`/`requiredScopes` is set. Missing scope: `403` with `Bearer error="insufficient_scope", scope="data:write", resource_metadata="…", error_description="…"`. From inside the handler, `throw createInsufficientScopeError(["data:write"])` (`better-auth/oauth2`, [core verify.ts L603](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/core/src/oauth2/verify.ts#L603)) produces the same 403; any other thrown error propagates ([handler.ts L161-L168](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/handler.ts#L161-L168)).

User id: `accessTokenClaims.sub` (the Better Auth `user.id`; `token.ts` sets `sub: user?.id ?? client.clientId`). Client: `accessTokenClaims.azp` (verification also copies `azp` into `client_id`, [core verify.ts L377-L378](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/core/src/oauth2/verify.ts#L377-L378)). Scopes: `String(accessTokenClaims.scope).split(" ")`.

Handing it to the SDK: the wrapper passes claims, not an `AuthInfo`; build one and pass it as `mcpServerHandler.fetch(request, { authInfo })`; tools read it as `ctx.http.authInfo` ([mcp.mdx L230](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/mcp.mdx#L230); SDK docs [serving/http](https://ts.sdk.modelcontextprotocol.io/v2/serving/http.html), [serving/authorization](https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization.html), [createMcpHandler API](https://ts.sdk.modelcontextprotocol.io/v2/api/@modelcontextprotocol/server/server/createMcpHandler.html)). The SDK's authorization page builds it as `{ token, clientId: payload.sub, scopes: payload.scopes, expiresAt: payload.exp, resource }`; the full `AuthInfo` field list is unverified (the API page links it but I could not fetch the type page). `createMcpHandler(factory, { legacy: "reject" | "stateless" })`, default `"stateless"`; `"reject"` answers a 2025-xx `initialize` with `400` / `-32022 Unsupported protocol version` and only serves `2026-07-28` ([legacy-clients](https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients.html)). The plan's "keep legacy accepted until Claude/ChatGPT are confirmed" is the default.

A route that runs separately from the auth server uses `createMcpProtectedRequestHandler({ issuer, audience, jwksUrl, requiredScopes }, handler)` instead ([handler.ts L127-L170](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/handler.ts#L127-L170)).

## 4. Database tables for Drizzle

Yes, plugin tables map through the Drizzle adapter exactly like the core ones: the adapter resolves every model by `schema[model]` where `model` is the Better Auth model name, and matches columns by the TypeScript property name of the Drizzle table ([drizzle-adapter.ts L215-L231](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/drizzle-adapter/src/drizzle-adapter.ts#L215-L231); [drizzle.mdx L128-L190](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/adapters/drizzle.mdx#L128-L190)). So the same convention as `authUsers`: camelCase properties, snake_case column names, and pass `schema: { ..., oauthClient: oauthClients, jwks: authJwks, ... }` to `drizzleAdapter`. Both plugins also accept a `schema` option to rename models/fields on their side ([oauth.ts L1752](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L1752); [jwt/types.ts L188](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/better-auth/src/plugins/jwt/types.ts#L188)), but mapping in the adapter is enough.

Type mapping the CLI uses for Postgres, so a hand-written Drizzle schema matches what `npx auth generate` would emit ([cli drizzle.ts L151-L220](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/cli/src/generators/drizzle.ts#L151-L220)): `string` → `text`, `boolean` → `boolean`, `number` → `integer`, `date` → `timestamp`, `string[]` → `text(...).array()`, `json` → `jsonb`, `id` → `text("id").primaryKey()`. The repo's `withTimezone: true` timestamps are fine.

Fields per model (`required: false` = nullable; from [schema.ts](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/schema.ts) and [jwt/schema.ts](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/better-auth/src/plugins/jwt/schema.ts)):

**`oauthClient`**: `id`; `clientId` string unique not null; `clientSecret`; `clientDiscoveryId` (`"cimd"` for discovered clients); `disabled` boolean default false; `skipConsent` boolean; `enableEndSession` boolean; `subjectType`; `scopes` string[]; `clientCredentialsScopes` string[] default `[]`; `userId` → `auth_users.id`, indexed; `createdAt`, `updatedAt` date; `name`, `uri`, `icon`; `contacts` string[]; `tos`, `policy`, `softwareId`, `softwareVersion`, `softwareStatement`; `redirectUris` string[] **not null**; `postLogoutRedirectUris` string[]; `backchannelLogoutUri`; `backchannelLogoutSessionRequired` boolean; `tokenEndpointAuthMethod`; `applicationType`; `jwks` string; `jwksUri`; `grantTypes` string[]; `responseTypes` string[]; `requirePKCE` boolean; `dpopBoundAccessTokens` boolean default false; `referenceId`; `metadata` json. (`expiresAt` is in the record vocabulary but not in the schema; unverified whether the CLI adds it.)

**`oauthResource`**: `id`; `identifier` string unique not null; `name` string not null; `accessTokenTtl` number; `refreshTokenTtl` number; `signingAlgorithm`; `signingKeyId`; `allowedScopes` string[]; `customClaims` json; `dpopBoundAccessTokensRequired` boolean default false; `disabled` boolean default false; `createdAt`, `updatedAt`; `policyVersion` number default 1; `metadata` json.

**`oauthClientResource`**: `id`; `clientId` → `oauthClient.clientId` cascade, indexed; `resourceId` → `oauthResource.identifier` cascade, indexed; `metadata` json; `createdAt`; unique `(clientId, resourceId)`.

**`oauthRefreshToken`**: `id`; `token` string unique not null; `clientId` → `oauthClient.clientId`, indexed; `sessionId` → `auth_sessions.id` on delete set null, indexed; `userId` → `auth_users.id` not null, indexed; `referenceId`; `authorizationCodeId` indexed; `resources` string[]; `requestedUserInfoClaims` string[]; `expiresAt`, `createdAt` date; `revoked` date; `rotatedAt` date; `rotationReplayResponse` string; `rotationReplayExpiresAt` date; `authTime` date; `confirmation` json; `scopes` string[] not null.

**`oauthAccessToken`** (only written for opaque tokens; still required): `id`; `token` string unique; `clientId` → `oauthClient.clientId` not null, indexed; `sessionId` → `auth_sessions.id` set null, indexed; `userId` → `auth_users.id`, indexed; `referenceId`; `authorizationCodeId` indexed; `resources` string[]; `requestedUserInfoClaims` string[]; `refreshId` → `oauthRefreshToken.id`, indexed; `expiresAt`, `createdAt`; `revoked` date; `confirmation` json; `scopes` string[] not null.

**`oauthConsent`**: `id`; `clientId` → `oauthClient.clientId` not null, indexed; `userId` → `auth_users.id`, indexed; `referenceId`; `resources` string[]; `requestedUserInfoClaims` string[]; `scopes` string[] not null; `createdAt`, `updatedAt`.

**`oauthClientAssertion`**: `id` (a digest of the assertion `jti`, primary key is the replay guard); `expiresAt` date not null. Nothing prunes expired rows ([oauth-provider.mdx, schema section](https://better-auth.com/docs/plugins/oauth-provider#schema)). Needed because ChatGPT authenticates with `private_key_jwt` (Q7).

**`jwks`**: `id`; `publicKey` string not null; `privateKey` string not null (AES-256-GCM encrypted with the auth secret unless disabled); `createdAt` date not null; `expiresAt` date; `alg` string; `crv` string.

Store the "Connected AIs" page from `oauthConsent` (client, scopes, `updatedAt`) joined to `oauthClient.name`, and revoke with `POST /api/auth/oauth2/delete-consent` plus `revoke` of the refresh token; deleting a consent alone does not revoke issued tokens ([oauth-provider.mdx L389-L401](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L389-L401)).

## 5. Consent page contract

Redirect: `handleRedirect(ctx, `${consentPage}?${signedQuery}`)` where the signed query is every `/oauth2/authorize` parameter the client sent (`client_id`, `redirect_uri`, `scope`, `state`, `code_challenge`, `code_challenge_method`, `resource`, `response_type`, optional `claims`, `prompt`) plus `exp` (= now + `codeExpiresIn`, 10 min), `ba_iat`, `ba_param` and `sig` ([authorize.ts L1055-L1115](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/authorize.ts#L1055-L1115); [signed-query.ts L1-L3](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/signed-query.ts#L1-L3)). The docs describe it as "`client_id`, `scope`, and, when requested, `claims`" ([oauth-provider.mdx L1114](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L1114)).

Server side of the page ([oauth-provider.mdx L1116-L1131](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L1116-L1131); [utils/index.ts L251-L271](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/utils/index.ts#L251-L271)):

```ts
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
const query = new URL(request.url).search.slice(1);
const { secret } = await auth.$context;
if (!(await verifyOAuthQueryParams(query, secret))) return 400;
const params = new URLSearchParams(query);
const scopes = params.get("scope")!.split(" ");       // what to show
const clientId = params.get("client_id")!;             // "https://claude.ai/oauth/claude-code-client-metadata"
const redirectHost = new URL(params.get("redirect_uri")!).host;
```

Client name: the public-client endpoint (session required) returns `client_id, client_name, client_uri, logo_uri, contacts, tos_uri, policy_uri` ([oauthClient/endpoints.ts L65-L96](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauthClient/endpoints.ts#L65-L96); docs "Get Public Client", [oauth-provider.mdx L175-L190](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L175-L190)); or read `oauthClient.name` by `clientId` with Drizzle, which is simpler in a server component.

Accept / deny: `POST /api/auth/oauth2/consent`, session cookie required, JSON body `{ accept: boolean, scope?: "space separated subset", claims?, oauth_query: "<the page's raw query string>" }` ([oauth.ts L795-L815](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L795-L815)). `oauth_query` is what the `before` hook verifies and loads into request state; without it the endpoint fails with `invalid_request: missing oauth query` ([oauth.ts L633-L661](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L633-L661); [consent.ts L28-L35](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/consent.ts#L28-L35)). Response is `{ redirect: true, url }`: on accept, `url` is `redirect_uri?code=…&state=…&iss=…`; on deny, `redirect_uri?error=access_denied&error_description=User%20denied%20access&state=…&iss=…` ([consent.ts L78-L91](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/consent.ts#L78-L91); [authorize.ts L1042-L1052](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/authorize.ts#L1042-L1052)). Consent is upserted per `(clientId, userId, referenceId)`, so a second connection from the same client skips the page unless scopes grew ([consent.ts L109-L154](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/consent.ts#L109-L154); [authorize.ts L938](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/authorize.ts#L938)). `authClient.oauth2.consent(...)` from `oauthProviderClient()` does the same call and forwards `oauth_query` automatically ([oauth-provider.mdx L1133-L1146](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L1133-L1146)).

Login page: an unauthenticated authorize request redirects to `loginPage?<same signed query>`. To resume after Google sign-in, the sign-in request must send `oauth_query` (the page's raw query string) in the body of `POST /api/auth/sign-in/social`; the hook stores it in server-side OAuth state across the Google redirect, and the `after` hook on the callback that sets the session cookie re-runs authorize and redirects to consent or back to the client ([oauth.ts L664-L676, L681-L744](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L664-L676)). With `authClient.signIn.social({ provider: "google", callbackURL, fetchOptions: { body: { oauth_query } } })` or the `oauthProviderClient()` plugin, which adds it ([oauth-provider.mdx L1084-L1088](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L1084-L1088)). The pre-release gate (`isAdmitted`) must then run on the consent page: refuse consent there with a plain message, as the plan says.

## 6. Redirect URIs and `iss`

Matching is exact, except that a registered **http loopback** URI (`localhost`, `127.0.0.1`, `[::1]`) matches any port; everything else in the URI must be identical, fragments and userinfo are rejected ([authorize.ts L246-L336](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/authorize.ts#L246-L336); [oauth-provider.mdx L1381](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L1381)). Claude Code's document registers `http://localhost/callback` and `http://127.0.0.1/callback`; `stripLoopbackRedirectPort` turns a requested `http://127.0.0.1:53421/callback` into `http://127.0.0.1/callback`, which equals the registered value, so RFC 8252 §7.3 port variance works without `validateRedirectUri`. Registration rules for such URIs: a `native` client may register `http` on exactly those three hosts with any port; `web` clients may not; a CIMD client with no `application_type` is stored as `null` and validated against the union ([oauth-provider.mdx L456-L467](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L456-L467)).

`iss` (RFC 9207): set on the success redirect (`code`, `state`, `iss`) and on every error redirect, and `authorization_response_iss_parameter_supported: true` is in the metadata ([authorize.ts L1050, L77-L90](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/authorize.ts#L1050); [metadata.ts L99](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/metadata.ts#L99); [oauth-provider.mdx L506](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L506)). Value: `https://storelah.com/api/auth`.

## 7. CIMD plugin

Metadata: `cimd()` contributes `client_id_metadata_document_supported: true` ([cimd/index.ts L35](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/cimd/src/index.ts#L35)); any contributed client discovery flips `public_client_supported`, so `token_endpoint_auth_methods_supported` becomes `["none", "client_secret_basic", "client_secret_post", "private_key_jwt"]` ([metadata.ts L121-L134, L68-L76](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/metadata.ts#L121-L134)). Both of Claude's conditions hold without DCR.

`metadataProfile: "mcp-2026-07-28"`: the only profile value; on top of draft-02 validation it makes `client_name` (non-empty) and `redirect_uris` (non-empty array of absolute http(s) or private-use URIs) mandatory, because MCP 2026-07-28 pins CIMD draft-00 ([cimd/types.ts L9, L86-L93](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/cimd/src/types.ts#L9); [validate-metadata-document.ts L198-L206, L279-L296](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/cimd/src/validate-metadata-document.ts#L198-L206); [cimd.mdx L12](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/cimd.mdx#L12)).

Fetching Claude's and ChatGPT's documents (both fetched 2026-10-22, 200 `application/json`, 317 B and 544 B):

- `https://claude.ai/oauth/claude-code-client-metadata`: `client_name: "Claude Code"`, `client_uri: https://claude.ai` (same origin as `client_id`, satisfies the default `originBoundFields`), `redirect_uris` loopback, `grant_types: [authorization_code, refresh_token]`, `token_endpoint_auth_method: "none"`. Passes every rule in `validateClientIdUrl`/`validateCimdMetadata` (HTTPS, explicit path, public host, no forbidden fields).
- `https://chatgpt.com/oauth/client.json`: `client_name: "ChatGPT"`, `client_uri: https://chatgpt.com/`, `redirect_uris: [https://chatgpt.com/connector_platform_oauth_redirect]`, `token_endpoint_auth_method: "private_key_jwt"`, `jwks_uri: https://chatgpt.com/oauth/jwks.json`, `token_endpoint_auth_signing_alg: "RS256"`, `logo_uri` on `persistent.oaistatic.com`. Accepted: `private_key_jwt` with `jwks_uri` is allowed for CIMD clients ([validate-metadata-document.ts L221-L248](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/cimd/src/validate-metadata-document.ts#L221-L248)); `jwks_uri` must be a trusted origin **or the document's own origin**, which it is ([register.ts L647-L664](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/register.ts#L647-L664)); RS256 is in `PRIVATE_KEY_JWT_SIGNING_ALGORITHMS` ([core client-assertion.ts L6-L17](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/core/src/oauth2/client-assertion.ts#L6-L17)); `logo_uri` only needs to be a credential-free public https URL; unknown members are stripped. Each ChatGPT token request writes one `oauthClientAssertion` row (replay guard), and the jwks is fetched through the same SSRF-guarded transport with a 64 KiB cap ([cimd.mdx L209](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/cimd.mdx#L209)). Unverified: that the DNS answers for `claude.ai` and `chatgpt.com` are public-routable from Railway (they are CDN hosts; the transport rejects any non-public answer).

SSRF protection in `@better-auth/cimd/node`: HTTPS only, GET/HEAD only, `dns.lookup(all: true)` once, every answer must pass `isPublicRoutableHost`, the first answer is pinned via a custom `lookup` on `https.request`, SNI/Host stay the original hostname, redirects are returned, never followed ([node.ts L33-L119](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/cimd/src/node.ts#L33-L119)). Application-layer limits: 5 s timeout, 5 KB document, 64 KiB JWKS, JSON media types ([cimd.mdx L209](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/cimd.mdx#L209)). Discovered clients persist in `oauthClient` with `clientDiscoveryId: "cimd"`; cache TTL `metadataRevalidationInterval` default 60 min; refresh fails closed ([cimd.mdx L199-L205](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/cimd.mdx#L199-L205)). Runtime: Node only for the bundled transport (Railway is Node, fine).

## 8. Token endpoint error codes

- Dead refresh token (not found, wrong client, expired, or revoked outside the 30 s reuse window): `400 { error: "invalid_grant" }`; a revoked token reused after the window also invalidates the whole family ([token.ts L1861-L1880, L1910-L1938](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/token.ts#L1861-L1880)).
- Unknown `client_id` on `authorization_code`, `refresh_token`, device code: `invalid_client` with `error_description: "client not found"`, because the client is authenticated before the grant lookup (since 1.7.10, [oauth-provider CHANGELOG #11176, #11799](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/CHANGELOG.md); [token.ts L1830-L1840](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/token.ts#L1830-L1840); [oauth-provider.mdx L547](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L547)). Deleted DCR clients therefore re-register, as the plan expects.
- PKCE mismatch: `400 invalid_grant` ([CHANGELOG #11724](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/CHANGELOG.md)). Unknown resource: `invalid_target`.
- Rate limits on the token endpoint: 20/min per IP by default, authorize 30/min, register 5/min ([oauth.ts L1753-L1800](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/oauth-provider/src/oauth.ts#L1753-L1800)).

## 9. Upgrade 1.7.7 → 1.7.12

Patch releases only; no entry is marked breaking ([better-auth CHANGELOG 1.7.8-1.7.12](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/better-auth/CHANGELOG.md)). Relevant to this app:

- 1.7.8: cookie attributes aligned with RFC 6265bis; `customSession` fixes; `generateId: "uuid"` single-use fixes; generic OAuth discovery retry. Drizzle adapter 1.7.8: string-mode date columns now work and are read as UTC (this repo uses `timestamp` date mode, unaffected) ([drizzle-adapter CHANGELOG](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/drizzle-adapter/CHANGELOG.md)).
- 1.7.10: Google One Tap changes only (not used); new subpath imports.
- 1.7.11: Postgres `int8` recognised in migration diffs. Expo 1.7.11: sends the Expo origin header when linking a social account with an ID token ([expo CHANGELOG](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/expo/CHANGELOG.md)), which matches this app's Apple ID-token flow.
- 1.7.12: JWT plugin verifies with the stored key's algorithm instead of the token header's; `getSession` keeps the DB error as `cause`; OAuth proxy callbacks validate issuer/nonce.
- Nothing touches `nextCookies`, `account.accountLinking`, `trustedOrigins`, or the Google/Apple providers beyond the One Tap items.

Mechanics: bump `better-auth`, `@better-auth/core`, `@better-auth/expo` to `1.7.12` and add `@better-auth/mcp`, `@better-auth/cimd` at the same version; the mobile app (`packages/shared`, `apps/mobile`) shares `@better-auth/expo`, so run its checks too.

## 10. Other things the plan gets wrong or leaves implicit

- "Access tokens are JWTs verified against `/api/auth/jwks`, no DB hit per tool call": true only with `resource` in the token request (correction 5) and with one in-process JWKS fetch (correction 6).
- "OAuth endpoints … plus the two discovery documents": only the base-path alias of one of them is served by the catch-all route (correction 1).
- "`npx auth migrate`" is not needed; Drizzle tables declared by hand and `drizzle-kit generate` are supported (Q4). Keep the eight tables in `drizzle/` migrations.
- The consent page must carry the whole signed query to `/oauth2/consent` as `oauth_query`, and the Google sign-in started from the login page must send it too, or the authorize flow does not resume (Q5).
- `scopes` must list `offline_access` explicitly (correction 4). Without `openid` there is no `/.well-known/openid-configuration`, which is fine for MCP.
- The 401 challenge advertises `scope` only if `requiredScopes`/`challengeScopes` is set; set `requiredScopes: ["data:read"]` on the route so Claude requests it.
- Claude's connector requests `urn:ietf:params:oauth:grant-type:jwt-bearer` during DCR; since 1.7.10 unsupported grants are dropped instead of failing registration ([oauth-provider.mdx L454](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L454)). With CIMD this does not arise.
- `baseURL` must be the public URL (`https://storelah.com`): the DPoP `htu` check and the metadata use it, not the request host ([oauth-provider.mdx L556](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/oauth-provider.mdx#L556)). Dev tunnels for phase 1 need `BETTER_AUTH_URL` set to the tunnel origin and `resource` set to `https://<tunnel>/mcp` (an `http://localhost:3000/mcp` resource is accepted for local runs, [handler.ts L89-L96](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/packages/mcp/src/handler.ts#L89-L96)).
- Prisma-only caveat in the docs about `allowedScopes` does not apply to Drizzle ([mcp.mdx L151](https://github.com/better-auth/better-auth/blob/f4260a95cddc0a7640f57c37cf624de019df324f/docs/content/docs/plugins/mcp.mdx#L151)).

## Suggested `src/lib/auth.ts` delta (from the verified sources)

```ts
import { jwt } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";

const MCP_RESOURCE = `${cfg.baseUrl}/mcp`;

betterAuth({
  // ...
  disabledPaths: ["/token"],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: authUsers, session: authSessions, account: authAccounts, verification: authVerifications,
      jwks: authJwks,
      oauthClient: oauthClients, oauthResource: oauthResources, oauthClientResource: oauthClientResources,
      oauthRefreshToken: oauthRefreshTokens, oauthAccessToken: oauthAccessTokens,
      oauthConsent: oauthConsents, oauthClientAssertion: oauthClientAssertions,
    },
  }),
  plugins: [
    expo(),
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: "/connect/sign-in",
      consentPage: "/connect/consent",
      resource: MCP_RESOURCE,
      scopes: ["data:read", "data:write", "offline_access"],
      grantTypes: ["authorization_code", "refresh_token"],
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: "infer",
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    nextCookies(), // stays last
  ],
});
```

Plus `src/app/.well-known/oauth-protected-resource/[[...resource]]/route.ts` and `src/app/.well-known/oauth-authorization-server/[[...issuer]]/route.ts` forwarding to `auth.handler`, and `src/app/mcp/route.ts` with `requireMcpAuth(auth, handler, { resource: MCP_RESOURCE, requiredScopes: ["data:read"] })`.
