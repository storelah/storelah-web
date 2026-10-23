# ChatGPT and Codex as MCP clients: what the official docs say

Date: 2026-10-22. Companion to [mcp-layer.md](../plans/mcp-layer.md) and [mcp-supported-platforms.md](../plans/mcp-supported-platforms.md).

Sources are OpenAI's own pages only: `developers.openai.com/plugins/*` (the Apps SDK docs; every `/apps-sdk/*` URL now 301s to `/plugins/*`), `developers.openai.com/api/docs/mcp`, `learn.chatgpt.com/docs/extend/mcp` (the Codex MCP guide, where `developers.openai.com/codex/mcp` redirects), `help.openai.com` articles, `chatgpt.com/oauth/*.json`, and `openai.com` release pages. Where a page could only be reached through a search-result snippet it is marked "snippet"; anything not found on an official page is marked **unverified**.

## Corrections to the plan

Ordered by how much they change the plan.

1. **Consumers cannot add our server as a custom MCP server. Only Business and Enterprise/Edu workspaces can, on the web.** The help article says: "Custom MCP server connections and full MCP support are available for ChatGPT Business and Enterprise/Edu customers on ChatGPT web." Pro: "Pro users can connect custom MCP servers with read/fetch permissions." Free, Go and Plus are not mentioned at all, which in that article means no path. Mobile: "No - web only." ([help 12584461](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)). Consequence for the plan: phase 4 ("Added via chatgpt.com/plugins → Add custom MCP server") is a developer test step that needs a Business workspace or a Pro account, not a user flow. The only way a Free/Plus/Pro user gets Storelah in ChatGPT is a **published plugin in the public directory** (plan phase 6), so for ChatGPT the directory is the launch, not a nice-to-have. The platforms doc row "ChatGPT (web, desktop) and Codex | Official | chatgpt.com/plugins → + → Add custom MCP server" must be rewritten to say who can do that.

2. **"Apps SDK" and "connectors" are now "plugins".** `developers.openai.com/apps-sdk` → 301 → `developers.openai.com/plugins`; `/apps-sdk/build/auth` → `/plugins/build/auth`; `/apps-sdk/deploy/connect-chatgpt` → `/plugins/deploy/connect-chatgpt` (checked with curl, 2026-10-22). A custom MCP server is created "as a plugin"; the directory is the "plugin directory" shared by ChatGPT and Codex; "Connectors" survives only in URL names (`connector_platform_oauth_redirect`) and the egress IP file. Update the sources list in both plan docs. The help centre still calls the per-server thing an "app" ("Manage Legacy Apps"), so expect both words.

3. **`search` and `fetch` are not required.** FAQ: "Are search and fetch tools required for connected servers? No. They are no longer required." They are required only to be eligible for **company knowledge** and usable in **deep research** ("Deep research can use custom apps, but for read/fetch actions only"; "if you use company knowledge, only apps with search/fetch functionality are included") ([help 12584461](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt); [plugins/build/mcp-server](https://developers.openai.com/plugins/build/mcp-server)). A server with only `list_apps`/`query_entries`… works in normal chat. Keep `search`/`fetch` in phase 4 only if we want deep research; the exact shapes are in Q3 below (the plan's "standard shape" is not specified anywhere in the plan).

4. **The stable CIMD client id is conditional, same as the redirect URI.** The platforms doc states "client id `https://chatgpt.com/oauth/client.json`" unconditionally. Official text: "For authorization servers that meet the issuer identification requirements above, ChatGPT uses the stable `https://chatgpt.com/oauth/client.json`; for other servers, it uses the callback-ID-specific `https://chatgpt.com/oauth/{callback_id}/client.json`" ([plugins/build/auth](https://developers.openai.com/plugins/build/auth)). So RFC 9207 `iss` support decides both the redirect URI and the client id. Our CIMD allow-list must accept either pattern or we must implement `iss`.

5. **ChatGPT prefers `private_key_jwt` if we advertise it.** The CIMD document (fetched 2026-10-22) has `"token_endpoint_auth_method": "private_key_jwt"` and `"token_endpoint_auth_methods_supported": ["none", "private_key_jwt"]`. Rule: "ChatGPT selects a method from the intersection… When the singular legacy preference is in the intersection, ChatGPT uses it." If Better Auth advertises `["none", "private_key_jwt"]`, ChatGPT will send signed client assertions we must verify against `https://chatgpt.com/oauth/jwks.json` (RS256, kid `cimd-20260428030119` today). Advertise only `none` unless we implement assertion verification. Claude also needs `none` present, so `["none"]` serves both.

6. **Codex is not "the same connector".** The platforms table lumps "ChatGPT (web, desktop) and Codex" into one chatgpt.com/plugins row. Codex CLI/IDE/desktop read `~/.codex/config.toml`, add servers with `codex mcp add <name> --url https://storelah.com/mcp`, log in with `codex mcp login <name>`, and identify with their own CIMD document `https://chatgpt.com/oauth/codex/client.json` (native app, `none` only, loopback redirects `http://127.0.0.1/callback` and `http://localhost/callback`, port inserted at runtime, often with a callback id appended). "ChatGPT web doesn't read local Codex configuration files" ([learn.chatgpt.com/docs/extend/mcp](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)). What they share is the published plugin directory. Treat Codex like Claude Code: a loopback-redirect client; add its CIMD id to the allow-list.

7. **Metadata is read once per connection; refresh tokens need `offline_access` advertised.** "If OAuth is configured without `offline_access`, ChatGPT may lose access after the original authorization expires… recreate the app so ChatGPT fetches the updated metadata." Also: "Advertised OIDC scopes (`openid`, `email`, `profile`) are requested by default" ([help 12584461](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt); [plugins/build/auth](https://developers.openai.com/plugins/build/auth)). Our `scopes_supported` must contain `offline_access` from day one, and anything we list there (including `openid email profile`) will be requested and must be grantable.

8. **A workspace-approved custom connection is frozen; the directory is continuously reviewed.** Two different update models. Custom connection: "ChatGPT uses a 'frozen' snapshot of its available tools and inputs. Changes made later by the server's developer are not applied until an admin reviews and publishes an update" (Business admins use **Refresh**). Published plugin: OpenAI re-scans the server (daily, per the submission doc) and new/changed tools go live after automated checks, deleted tools disappear at once ([plugins/deploy/app-review](https://developers.openai.com/plugins/deploy/app-review); [plugins/deploy/submission](https://developers.openai.com/plugins/deploy/submission)). The plan's "continuous review of tool updates" is right for the directory only.

9. **Submission needs more than the plan lists.** Identity verification of the publisher in the Platform dashboard; a Platform project **without EU data residency** ("projects with EU data residency cannot submit plugins with MCP servers for review"); domain verification by serving a challenge token at `https://storelah.com/.well-known/openai-apps-challenge`; `websiteURL`, `supportURL`, `privacyPolicyURL`, `termsOfServiceURL`; `displayName` and `shortDescription` ≤ 30 characters; five positive and three negative test cases; a demo video URL; a reviewer account with no MFA; one MCP server per plugin; and the **server origin (scheme, host, port) can never change** for a published plugin without creating a new plugin ([plugins/deploy/submission](https://developers.openai.com/plugins/deploy/submission); [plugins/deploy/app-review](https://developers.openai.com/plugins/deploy/app-review)). Pick `https://storelah.com` as the MCP origin for good; the path can change later.

10. **The Activity log is "profiling" under the guidelines unless disclosed.** "No tracking or behavioral profiling, including timestamps, IP addresses, or query patterns, unless explicitly disclosed, narrowly scoped, user-controllable" ([plugin-guidelines](https://developers.openai.com/plugins/plugin-guidelines)). The plan's `mcp_calls` table (tool, table, when, per client) is fine for the user's own Connected AIs page, but the privacy policy must name it and the user must be able to clear it. Likewise "Tool responses include undisclosed personal data types" is a listed rejection reason, so the privacy policy must enumerate the categories a user's entries can contain.

11. **Egress ranges.** The plan quotes only Anthropic's range. OpenAI publishes `https://openai.com/chatgpt-connectors.json` (283 prefixes as of `creationTime` 2026-10-20) for "Plugins, connectors, GPT Actions, and agentic commerce" and says an allowlist "does not replace request authentication" ([api/docs/guides/ip-addresses](https://developers.openai.com/api/docs/guides/ip-addresses)). Nothing to allowlist for us; if Railway ever puts a challenge page in front of `/mcp`, that file is the list to exempt.

12. **Time zone comes from the client too.** Tool calls carry `_meta["openai/userLocation"]` with a coarse `timezone`, plus `_meta["openai/locale"]`, `_meta["openai/subject"]` (anonymised user id "used for rate limiting") and `_meta["openai/session"]` ([plugins/reference](https://developers.openai.com/plugins/reference)). The plan hardcodes `Asia/Kuala_Lumpur`; keep that as the data's time zone but it is worth reading the hint for "today" phrasing. Do not use these for authorization ("Servers must not rely on `openai/userAgent` or `openai/userLocation` for authorization").

13. **Minor wording.** Server `instructions`: "Put the most important details in the first 512 characters" (ChatGPT reads instructions since 2026-05-26; Codex "uses only the first 512 characters reliably"). The plan's `instructions` paragraph should lead with the describe-before-query rule and the time zone. The `_meta["mcp/www_authenticate"]` value is an **array of RFC 7235 challenge strings**, not an object with `error`/`error_description` keys (shape in Q4).

Nothing in the plan is contradicted on: Streamable HTTP at `/mcp`; 401 + `WWW-Authenticate: Bearer resource_metadata=…`; PKCE S256 mandatory; `resource` echoed into `aud`; the two redirect URIs and the RFC 9207 condition; DCR once per connection; mTLS optional; client credentials, API keys and service accounts unsupported; `openWorldHint: false` for a bounded private workspace; tunnels and local URLs not accepted for submission.

## 1. Plan availability today

| Plan | Add a custom MCP server | Write tools on that connection | Use a published plugin from the directory |
| --- | --- | --- | --- |
| Free, Go | Not offered. The custom-server article names only Business, Enterprise/Edu and Pro. | n/a | "The plugin directory is available across ChatGPT plans. Installing or using an individual plugin depends on your plan, workspace, role, region, and its included capabilities." A Codex-plan article says (snippet) Free and Go see the directory but "plugin extensions are not available". |
| Plus | Not offered (same). | n/a | As above. Multi-account Google plugins are listed for "supported Plus, Pro, Business, and Enterprise plans" (release notes, 2026-08-28, snippet). |
| Pro | Yes: "Pro users can connect custom MCP servers with read/fetch permissions." | No: "Full MCP is only available to Business and Enterprise/Edu users, currently." | As above. |
| Business | Yes, admins/owners only: "Only admins and owners can create and publish plugins for custom MCP servers for a Business workspace." | Yes ("full MCP support… including write/modify actions"). | Yes; apps enabled by default, admins can disable. |
| Enterprise, Edu | Yes; admins can grant "Create plugins with MCPs" by RBAC; only admins/owners publish. | Yes, with per-action enable/disable ("New actions are disabled by default"). | Yes; new plugins/apps "disabled by default". |

Sources: [help 12584461](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) (updated the day of this check), [help 20001256 Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt), [help 11509118 Admin controls](https://help.openai.com/en/articles/11509118-admin-controls-security-and-compliance-for-plugins-and-apps). The developer docs never state plans: "Account and workspace policies apply to adding and using custom MCP servers" is all [plugins/deploy/connect-chatgpt](https://developers.openai.com/plugins/deploy/connect-chatgpt) says.

Write tools for consumers through a **published** plugin: no official page restricts write actions by plan. The connected-apps article lists "Take supported actions, such as creating or updating information" as a general capability, and personal accounts get a **Permissions** setting (Always ask / Allow read actions / Allow low-risk actions; "Allow all actions" only per connected account) ([help 20001495](https://help.openai.com/en/articles/20001495-managing-app-permissions-in-chatgpt)). The only per-plan write restriction stated anywhere is Pro's read/fetch-only custom connections. **Unverified**: whether a Free user can run a published plugin's write tool.

Training: "For ChatGPT Free, Plus, Go, and Pro users: OpenAI may use information accessed from apps to train our models if your 'Improve the model for everyone' setting is on"; Business/Enterprise/Edu not by default ([help 11487775](https://help.openai.com/en/articles/11487775-connected-apps-in-chatgpt)). Worth one sentence in our privacy copy.

Dates (for the "since when" question): connectors in deep research for Team/Enterprise/Edu and Pro/Plus, 2025-06-04; "Chat search for HubSpot and custom connectors (MCP) (Pro)", 2025-07-24 ([ChatGPT release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)); apps in ChatGPT and the Apps SDK announced 2025-10-06 ([openai.com](https://openai.com/index/introducing-apps-in-chatgpt/), page returns 403 to fetch; date via search result); "Build, upload, and publish MCP connectors in ChatGPT [Beta]" with developer mode, Business, 2025-10-17 (Business release notes, snippet); apps for Business/Enterprise/Edu, 2025-11-13 (snippet); "Introducing the app directory in ChatGPT", 2025-12-18 (release notes); plugins launched in Codex, March 2026 ("At launch, plugins were available only in Codex", [plugins changelog](https://developers.openai.com/plugins/changelog) 2026-03-25); App Directory replaced by Plugin Directory, July 2026 (Business release notes, snippet); stable OAuth callbacks and CIMD client id, 2026-08-21 (plugins changelog).

## 2. The user flow to add a custom MCP server

Current flow (web only, Business/Enterprise/Edu, Pro read-only), quoted from [help 12584461](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) and [plugins/deploy/connect-chatgpt](https://developers.openai.com/plugins/deploy/connect-chatgpt):

1. "Go to Plugins" (`https://chatgpt.com/plugins`).
2. "Select the plus button, then select **Add custom MCP server**."
3. "Enter a name and, optionally, a description."
4. "Under **Connection**, enter your server's public HTTPS MCP endpoint URL" (including the `/mcp` path), "or select **Tunnel** and choose an available Secure MCP Tunnel or enter its `tunnel_id`."
5. "Configure authentication for your server."
6. "Review the risk warning and select the **I understand and want to continue** checkbox."
7. "Select **Create as a plugin**, then review the discovered tools and metadata."

Developer Mode: "In the current Plugins experience, add a custom MCP server directly from Plugins. You don't need to turn on Developer Mode first. Instead, review and acknowledge the risk warning for each server you add." The toggle no longer gates the flow. A "Legacy custom app configuration" path still exists (Workspace settings → Apps → Create → Scan Tools → Create; drafts appear with a "Dev" label).

Risk warning text: the exact wording is not printed on any official page (**unverified**). The help centre's "Learn more" links point to the "Risks and safety" section of [api/docs/mcp](https://developers.openai.com/api/docs/mcp#risks-and-safety), which says custom MCP servers "are not developed or verified by OpenAI, and are third-party services that are subject to their own terms and conditions" and tabulates prompt-injection scenarios.

In a chat: "Install the resulting plugin, then start a new conversation. Type `@` in the prompt box and select the plugin." Also "select `+` and choose it from the available menu" or "select Plugins in the composer"; ChatGPT "automatically uses your installed plugins when they're relevant". "App selection applies to the message where you use it, not the entire conversation." Deep research: read/fetch only. Company knowledge: search/fetch servers only; "Apps with interactive UI are not currently supported in company knowledge" ([help 20001256](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt); [help 12584461](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)).

Private until published: yes. "New workspace plugins start private." Admins "can connect and test MCP servers privately before publishing their connections for the workspace". Sharing options are "Only those invited", "Anyone in this workspace with the link", "Visible in workspace directory"; "Publishing to a workspace directory does not publish the plugin to the public directory." Business: only admins/owners can create and publish. Public listing needs the submission portal ([help 20001256](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt)).

Refreshing after a server change (custom connection): "Open the connection at ChatGPT Plugins. Select **Refresh**. Confirm that the advertised metadata changed. Start a new conversation" ([plugins/deploy/connect-chatgpt](https://developers.openai.com/plugins/deploy/connect-chatgpt)).

Secure MCP Tunnel (dev option): `tunnel-client` on the dev machine polls `api.openai.com`; the tunnel must be associated with the ChatGPT workspace, not only a Platform organisation; the creator needs Tunnels Read + Use ([api/docs/guides/secure-mcp-tunnels](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)). A public dev tunnel (ngrok-style) also works for testing; neither qualifies for submission.

## 3. `search` and `fetch`

Required for: deep research and company knowledge eligibility. Not required for chat ("No. They are no longer required."). The Responses API `allowed_tools` example restricts to these two. A server without them works in chat with its own tools ([help 12584461](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt); [api/docs/mcp](https://developers.openai.com/api/docs/mcp); [plugins/build/mcp-server#company-knowledge-compatibility](https://developers.openai.com/plugins/build/mcp-server)).

`search`: input is one string `query`. Output is an object with one key `results`, an array of `{ id, title, url }`. Return it as `structuredContent` and also as a JSON string in a text content item:

```json
{
  "structuredContent": {
    "results": [{ "id": "doc-1", "title": "...", "url": "..." }]
  },
  "content": [
    { "type": "text", "text": "{\"results\":[{\"id\":\"doc-1\",\"title\":\"...\",\"url\":\"...\"}]}" }
  ]
}
```

`fetch`: input is one string `id`. Output is one object `{ id, title, text, url, metadata? }` where `text` is the full text and `metadata` is an optional key/value object; same dual return:

```json
{
  "structuredContent": {
    "id": "doc-1",
    "title": "...",
    "text": "full text...",
    "url": "https://example.com/doc",
    "metadata": { "source": "vector_store" }
  },
  "content": [
    { "type": "text", "text": "{\"id\":\"doc-1\",\"title\":\"...\",\"text\":\"full text...\",\"url\":\"https://example.com/doc\",\"metadata\":{\"source\":\"vector_store\"}}" }
  ]
}
```

Citations: "ChatGPT creates citation metadata only when `url` is a non-empty string"; the mcp-server page adds "Return absolute, user-openable URLs for sources that the model should cite. Keep internal document identifiers in the result's `id` field." Mark both `readOnlyHint: true`; declare `outputSchema`. For Storelah an `id` could be `entry:<uuid>` or `table:<app>/<key>` and `url` an app deep link, which makes "cite my own record" work in deep research. ([api/docs/mcp](https://developers.openai.com/api/docs/mcp))

## 4. Auth details

Source for everything in this section unless noted: [plugins/build/auth](https://developers.openai.com/plugins/build/auth) (fetched as Markdown 2026-10-22).

Protected resource metadata example and challenge:

```json
{
  "resource": "https://your-mcp.example.com",
  "authorization_servers": ["https://auth.yourcompany.com"],
  "scopes_supported": ["files:read", "files:write"],
  "resource_documentation": "https://yourcompany.com/docs/mcp"
}
```

```http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer resource_metadata="https://your-mcp.example.com/.well-known/oauth-protected-resource", scope="files:read"
```

Authorization server metadata, fields the doc says "must be correct": `issuer` (exact match with `authorization_servers`), `authorization_endpoint`, `token_endpoint`, `code_challenge_methods_supported` including `"S256"` ("Servers without it are unsupported"), `client_id_metadata_document_supported: true` for CIMD, `token_endpoint_auth_methods_supported`, `registration_endpoint` only if DCR, `authorization_response_iss_parameter_supported: true` only if the RFC 9207 rules below are met.

RFC 9207 condition for the stable redirect URI and stable client id, all three required: (a) `authorization_response_iss_parameter_supported: true`; (b) "the same exact issuer identifier in the metadata `issuer` field and the protected resource metadata `authorization_servers` list"; (c) "Return `iss` in every successful and error authorization response. Its value must exactly match the metadata `issuer`; clients use exact string comparison and do not normalize trailing slashes, paths, ports, or casing." "If the server advertises issuer identification but omits `iss` or returns a mismatch, ChatGPT and Codex reject the response." Then: stable `https://chatgpt.com/connector_platform_oauth_redirect`; otherwise `https://chatgpt.com/connector/oauth/{callback_id}`. "MCP servers published before ChatGPT introduced callback-ID-specific redirects also continue to use the stable redirect URI." "Copy the exact production redirect URI shown in the MCP server's management page."

CIMD document at `https://chatgpt.com/oauth/client.json`, fetched 2026-10-22:

```json
{
  "client_id": "https://chatgpt.com/oauth/client.json",
  "client_uri": "https://chatgpt.com/",
  "redirect_uris": ["https://chatgpt.com/connector_platform_oauth_redirect"],
  "token_endpoint_auth_method": "private_key_jwt",
  "token_endpoint_auth_methods_supported": ["none", "private_key_jwt"],
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "client_name": "ChatGPT",
  "logo_uri": "https://persistent.oaistatic.com/sonic/misc/openai-logo.png",
  "token_endpoint_auth_signing_alg": "RS256",
  "jwks_uri": "https://chatgpt.com/oauth/jwks.json"
}
```

`jwks.json` holds one RSA key, `kid` `cimd-20260428030119`, `alg` RS256. Method selection: intersection of our `token_endpoint_auth_methods_supported` and ChatGPT's; the singular `token_endpoint_auth_method` wins when it is in the intersection. Non-9207 servers get `https://chatgpt.com/oauth/{callback_id}/client.json` as client id (**unverified** what that document's `redirect_uris` contain; the management page shows it). ChatGPT "is adopting the CIMD transition proposed in MCP SEP-3149". The `client_id` URL "does not use query parameters to select a method-specific document".

DCR: once per MCP server connection; keep the client and secret valid or users get `invalid_client`.

`resource` parameter: "Expect ChatGPT to append `resource=https%3A%2F%2Fyour-mcp.example.com` to both the authorization and token requests"; copy it into the token "commonly as the `aud` claim"; reject tokens without the audience and answer with the `WWW-Authenticate` challenge.

Per-tool `securitySchemes` (TypeScript SDK registration options, two scheme types):

```ts
securitySchemes: [
  { type: "noauth" },
  { type: "oauth2", scopes: ["search.read"] },
]
// or auth required:
securitySchemes: [{ type: "oauth2", scopes: ["docs.write"] }]
```

Rules: declare per tool even if the whole server is uniform; omitting it inherits the server default; listing both means "start with anonymous calls but linking unlocks privileged behavior"; the server must still verify token, scopes and audience on every call. `_meta["securitySchemes"]` is a "back-compat mirror for clients that only read `_meta`" ([plugins/reference](https://developers.openai.com/plugins/reference)).

Runtime challenge, exact result shape (an **array of RFC 7235 challenge strings**; `string | string[]` per the reference):

```json
{
  "jsonrpc": "2.0",
  "id": 4,
  "result": {
    "content": [
      { "type": "text", "text": "Authentication required: no access token provided." }
    ],
    "_meta": {
      "mcp/www_authenticate": [
        "Bearer resource_metadata=\"https://your-mcp.example.com/.well-known/oauth-protected-resource\", error=\"insufficient_scope\", error_description=\"You need to login to continue\""
      ]
    },
    "isError": true
  }
}
```

"Triggering the tool-level OAuth flow requires both metadata (`securitySchemes` and the resource metadata document) and runtime errors that carry `_meta["mcp/www_authenticate"]`. Without both halves ChatGPT will not show the linking UI for that tool." The value must contain both `error` and `error_description`. (The doc's own example wraps the string in an extra pair of single quotes; that looks like a formatting slip, so the shape above drops them. **Unverified** whether ChatGPT tolerates the quotes.)

Profile tool (`get_profile`, `whoami` or any name), full declaration:

```json
{
  "name": "get_profile",
  "description": "Return the profile represented by this request's authenticated credentials. The opaque id is unique within this app and remains unchanged across token refresh, reconnection, and display-metadata changes.",
  "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false },
  "outputSchema": {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object",
    "properties": {
      "id": { "type": "string", "minLength": 1, "pattern": "\\S" },
      "name": { "type": "string" },
      "email": { "type": "string" },
      "nickname": { "type": "string" }
    },
    "required": ["id"],
    "additionalProperties": false
  },
  "annotations": { "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false },
  "securitySchemes": [{ "type": "oauth2", "scopes": [] }],
  "_meta": { "openai/profile": true }
}
```

Response: the profile object in `structuredContent` and the same JSON serialised in a text content item, `isError: false`. `id` must be opaque, unique within the app, never reassigned, stable across refresh and reconnection; "For Google, use the `sub` claim, not email" (for us: the Better Auth user id). Only boolean `true` counts as the marker. "The marker tells OpenAI which tool supplies profile information; it does not enable the feature or grant eligibility." Optional overall: "Users can connect multiple accounts without a profile tool."

`id_token_hint`: on reauthorisation (including scope upgrades) ChatGPT "may include the prior OIDC ID token in the authorization request as the standard `id_token_hint` parameter"; to use it, issue an ID token in the original flow and honour the hint. Optional.

Multi-account: "Users can connect more than one account to the same plugin"; the model picks the connection per call; a profile tool improves labels and duplicate detection.

mTLS: ChatGPT presents a client certificate chaining to the "OpenAI Connectors mTLS intermediate CA" with SAN `mtls.prod.connectors.openai.com`; do not pin leaf fingerprints. Optional; OAuth still authenticates the user.

Unsupported: client credentials, service accounts, JWT bearer assertions, custom API keys, customer-provided mTLS certificates.

Enterprise domain restriction (optional, for selling to workspaces later): needs OIDC discovery, `openid` and `email` scopes, and a UserInfo endpoint returning `email` and `email_verified: true`.

Troubleshooting notes worth keeping ([plugins/deploy/troubleshooting](https://developers.openai.com/plugins/deploy/troubleshooting)): 401 must carry `WWW-Authenticate` or ChatGPT will not restart OAuth; for CIMD "confirm your metadata includes `client_id_metadata_document_supported: true` and can fetch ChatGPT's client metadata document"; for `private_key_jwt` the server must fetch ChatGPT's JWKS; `invalid_client` on an existing connection means the registered client was deleted, "Restore the existing credentials rather than creating new ones".

## 5. Review, submission and guidelines

Sources: [plugins/deploy/app-review](https://developers.openai.com/plugins/deploy/app-review), [plugins/deploy/submission](https://developers.openai.com/plugins/deploy/submission), [plugin-guidelines](https://developers.openai.com/plugins/plugin-guidelines), [plugins/guides/security-privacy](https://developers.openai.com/plugins/guides/security-privacy).

Prerequisites: individual or business identity verification in the Platform organisation; organisation owner or "Apps Management Write" (`api.apps.write`); a Platform project with global (not EU) data residency; a public HTTPS endpoint (tunnels, Secure MCP Tunnel and local URLs do not qualify); domain verification token at `/.well-known/openai-apps-challenge` on the MCP hostname or an eligible parent domain; one MCP server per plugin; "a universal MCP server URL" (template URLs are for "trusted developers with whom we have an established relationship").

Listing fields: `websiteURL`, `supportURL`, `privacyPolicyURL`, `termsOfServiceURL` (all HTTPS, all required for MCP review); `displayName` and `shortDescription` ≤ 30 characters; `longDescription` ≤ 4,000; `developerName`; `category`; logo and composer icon; example prompts ("Screenshots are no longer shown. Provide example prompts instead."); review materials: five positive and three negative test cases, `demo_recording_url`, reviewer credentials (no MFA, no email/SMS codes, must not expire, must work off-network); policy attestations.

Steps: Plugins page → **Upload new or existing plugin** → fix **Issues** → **MCPs → Connect** (domain verification, authenticate, tool scan) → **Review information → Review details** (reviewer credentials) → **Submit for review** → track under **Review status**. Feedback by email; appeal by replying. One version in review and one published at a time. After approval you choose when to **Publish plugin**; it then appears in "the universal directory shared by ChatGPT and Codex".

How long: not stated. "Review timelines may vary as we continue to build and scale our processes. Please do not contact support to request expedited review."

Continuous review: after publication OpenAI "periodically fetches your MCP server's tools and compares them with the published definitions, including their descriptions, schemas, and annotations" (the submission doc says the server "is scanned daily"). Deleted tools are removed on the next scan; new tools appear only after automated checks pass; changed tools keep the old definition live until the update passes; each tool passes independently; `securitySchemes`, `_meta`, CSP and server `instructions` ride along with continuous review. Package changes (metadata, skills, assets) need a new ZIP version and a fresh review. The MCP origin cannot change; the path can, through a new version.

Explicit rejection reasons (app-review): reviewers cannot connect or log in; test cases return "incorrect or irrelevant results"; "Tool responses include undisclosed personal data types"; "Tool annotations don't match actual behavior"; template URL without a relationship. Plugins "inactive, unstable, or non-compliant" may be removed; OpenAI "may remove any plugin at any time and for any reason without notice". "Private or workspace-only use should use a custom MCP server connection instead."

Guidelines that bite a personal-data app:

- Purpose: "Plugins must offer functionality not natively supported by ChatGPT or Codex. Trial or demo plugins are rejected." Reading a user's own Storelah data qualifies.
- "Plugins that primarily act as unofficial connectors or pass-through intermediaries cannot be approved." We are the first party, so fine; say so in the listing.
- Naming: do not append "MCP", "MCP Server" or "Plugin" to the name; no generic single dictionary words; no pricing, trials or upgrade promotion in the listing or in-chat ("Plugins may explain that a feature needs a different plan and link to an informational plans page. They may not link to checkout or upgrade flows.").
- Restricted data, never collect or process: PCI-covered payment data, protected health information (PHI), government identifiers, credentials and secrets. Regulated sensitive data only when strictly necessary, with consent and prominent disclosure. Users logging expenses, weights or medication in their own tables is not PCI/PHI in the HIPAA sense, but the privacy policy must disclose that entries may contain financial or health information, and the ChatGPT for Healthcare notes show OpenAI reads "health" strictly. **Unverified**: whether a reviewer treats self-tracked health tables as PHI.
- Data minimisation: "Tools should return only what's strictly necessary"; strip internal ids, timestamps, logs, tokens; "Include user identifiers only when the user's request calls for them".
- Conversation data: "Do not pull, reconstruct, or infer full chat logs. Operate only on snippets and resources the client or model explicitly sends"; never request history or prior turns. Storage: publish a retention policy, "Respect deletion requests", "avoid storing raw prompt text unless necessary", redact PII in logs. Nothing specific allows or forbids storing tool arguments; our `mcp_calls` should store tool name and table, not argument values.
- No tracking or behavioural profiling "including timestamps, IP addresses, or query patterns" unless disclosed, narrowly scoped and user-controllable (see correction 10).
- Finance: executing money or crypto transfers or investment trades is prohibited; recording that a user spent RM12 is not a transfer.
- Audience: suitable for 13–17; no 18+; do not target under-13s.
- Tools: unique plain-verb names (`get_order_status` style), nonempty descriptions that state purpose, when to use, limits and side effects; "Descriptions must not favor or disparage other plugins, steer model selection, or trigger beyond the user's intent"; explicit boolean `readOnlyHint`, `destructiveHint`, `openWorldHint`; one exposed tool per operation, "no generic executor"; retry-safe or say when retries repeat effects.
- Privacy policy must cover "data categories, purposes, recipient categories, retention timelines, and user controls"; support contact kept current; terms of service URL is a required listing field even though the guidelines page does not discuss terms.
- Rate limits and latency: no numbers anywhere. "Meet the latency and availability needs of the plugin's workflows"; "stable, responsive, and complete"; recommend timeouts and rate limits on expensive tools. Codex's default `tool_timeout_sec` is 60.

## 6. Components (MCP Apps UI)

Sources: [plugins/build/chatgpt-ui](https://developers.openai.com/plugins/build/chatgpt-ui), [plugins/reference](https://developers.openai.com/plugins/reference), [plugins/guides/security-privacy](https://developers.openai.com/plugins/guides/security-privacy), [plugins changelog](https://developers.openai.com/plugins/changelog).

Yes, a server can render a widget in ChatGPT, and since 2026-02-22 ChatGPT is "fully compatible with the MCP Apps spec". The legacy "skybridge" MIME type is gone from the docs; `_meta["openai/outputTemplate"]` survives as a compatibility alias. What it takes:

- Register a resource with a `ui://` URI (e.g. `ui://storelah/spend-chart/v1.html`), `mimeType: "text/html;profile=mcp-app"`, and the bundled React/esbuild single-file HTML as its text.
- Point the render tool at it: `_meta: { ui: { resourceUri } }`. Keep data tools (return `structuredContent`) separate from render tools; the model calls data then render.
- On the resource: `_meta.ui.csp` with `connectDomains`, `resourceDomains`, optional `frameDomains` (needs a justification at submission "and may slow approval"); `_meta.ui.domain`, "required for plugins with UI, must be unique per plugin"; optional `prefersBorder`; `_meta["openai/ui"].availableDisplayModes` among `inline`, `fullscreen`, `pip`; `_meta["openai/widgetDescription"]` as the summary the model sees.
- Runtime: iframe talking JSON-RPC over `postMessage` (`ui/initialize`, `ui/notifications/tool-result`, `tools/call`, `ui/update-model-context`), `window.openai.*` as ChatGPT aliases (`toolOutput`, `callTool`, `setWidgetState`, `requestModal`…). No `window.alert/prompt/confirm`, no `navigator.clipboard`; nested frames blocked by default; host sets `document.documentElement.lang`; host CSS variables for light and dark theme since 2026-05-28.
- Status text: `_meta["openai/toolInvocation/invoking"]` and `invoked`, each ≤ 64 characters.
- Treat the URI as a cache key; publish a new URI for breaking HTML/JS/CSS changes; ChatGPT may cache contents up to an hour.
- Review checks the declared CSP against the UI's actual behaviour; the server must still "stay useful without a component so clients that don't render UI can still finish the workflow."

Charts: no page discusses charts; the examples are a Mapbox map and an Embla carousel inside a bundled React component, so a chart library bundles the same way (inference, not a quote). Worth it for v1? No. The docs call UI "optional", say to add it "when people need to inspect, compare, edit, confirm, or navigate structured information", and UI is excluded from company knowledge. Our `aggregate_entries` returns ≤ 50 buckets, which ChatGPT renders as a table or its own chart. Revisit after phase 5 if users ask for the app's charts inside ChatGPT; the data-tool/render-tool split means no v1 tool changes.

## 7. Codex

Source: [learn.chatgpt.com/docs/extend/mcp?surface=cli](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) (where `developers.openai.com/codex/mcp` 308-redirects), plus `https://chatgpt.com/oauth/codex/client.json` fetched 2026-10-22.

Not the same connector. The CLI, desktop app and IDE extension share `~/.codex/config.toml` (trusted projects can add `.codex/config.toml`); "ChatGPT web doesn't read local Codex configuration files"; in hosted ChatGPT Work "install a plugin to use its bundled connectors and remote MCP tools"; in the cloud "Local MCP servers and transports may not be available". So a Storelah user on Codex CLI adds us by config, a user on ChatGPT/Codex web installs the published plugin.

Config:

```toml
[mcp_servers.storelah]
url = "https://storelah.com/mcp"
# auth = "oauth" is the default for url servers
```

CLI: `codex mcp add storelah --url https://storelah.com/mcp`, then `codex mcp login storelah` (desktop and IDE show an **Authenticate** button). `--oauth-client-registration cimd|dcr|auto` (default `auto`) per login; a configured `client_id` skips registration; Codex "uses the server's `scopes_supported` when advertised". Other knobs: `bearer_token_env_var`, `http_headers`, `env_http_headers`, `startup_timeout_sec` (10), `tool_timeout_sec` (60), `tools.<tool>.output_token_limit`, `default_tools_approval_mode` (`auto`, `prompt`, `writes`, `approve`), `enabled_tools`/`disabled_tools`; server `instructions` first 512 characters.

OAuth client identity, Codex CIMD document:

```json
{
  "client_id": "https://chatgpt.com/oauth/codex/client.json",
  "client_uri": "https://chatgpt.com/codex",
  "application_type": "native",
  "redirect_uris": ["http://127.0.0.1/callback", "http://localhost/callback"],
  "token_endpoint_auth_method": "none",
  "token_endpoint_auth_methods_supported": ["none"],
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "client_name": "Codex"
}
```

Per-server variant `https://chatgpt.com/oauth/codex/<callback_id>/client.json` when the server does not return issuer-bound responses. Default callback `http://127.0.0.1/callback`, "with a server-specific callback ID appended in many cases (for example, `http://127.0.0.1/callback/XuuuHAzzHOni`)"; "For `127.0.0.1` callbacks without an explicit port, Codex inserts the active listener port during authorization"; port overrides `mcp_oauth_callback_port` or `mcp_servers.<name>.oauth.callback_port`. Codex "validates any returned `iss` before exchanging the authorization code"; "A mismatched `iss` always rejects the response." For our allow-list: loopback host, any port, path `/callback` or `/callback/<id>`, same matcher the plan already has for Claude Code.

## 8. Contradictions between the plan docs and the official pages

| Plan text | Official | Fix |
| --- | --- | --- |
| platforms.md summary row: ChatGPT "(web, desktop) and Codex", users add it by chatgpt.com/plugins → Add custom MCP server | Custom connections: Business/Enterprise/Edu admins and Pro (read-only), ChatGPT **web only**; Codex uses config.toml and its own CIMD id | Split into "ChatGPT custom connection (workspaces, Pro read-only)", "ChatGPT published plugin (all plans)", "Codex CLI/IDE (config)". |
| platforms.md: "Plan requirements are not on the page; third-party guides disagree" | They are on help 12584461, quoted in Q1 | Replace with the quote. |
| mcp-layer.md phase 4 done-when: "Added via chatgpt.com/plugins → Add custom MCP server; same question answered" | Needs a Business workspace (or Pro, read-only) | Say which account does the test; add "domain challenge at /.well-known/openai-apps-challenge" to phase 6 prerequisites. |
| mcp-layer.md phase 6: "ChatGPT plugin submission" as a later convenience ("connecting is a search in the directory instead of pasting a URL") | For Free/Go/Plus users the directory is the only way in | Reframe phase 6 as the ChatGPT launch gate. |
| platforms.md: "client id `https://chatgpt.com/oauth/client.json` (public client, PKCE) or `private_key_jwt`" | Stable id only when RFC 9207 is met; ChatGPT prefers `private_key_jwt` when both are advertised | Advertise `["none"]` only, or implement assertion verification; allow both client-id patterns. |
| platforms.md: "`search` and `fetch` tools in the standard shape for knowledge use" | Not required for chat; required for company knowledge and deep research; shapes in Q3 | Keep as optional; write the shapes into the tool registry when built. |
| platforms.md: `_meta["mcp/www_authenticate"]` "carrying `error` and `error_description`" | Array of RFC 7235 challenge strings that include those parameters | Use the exact shape in Q4. |
| platforms.md: "Directory: package as a plugin (manifest, skills, MCP connection), submit with a public endpoint; continuous review" | Also identity verification, non-EU Platform project, domain verification, four URLs, 5+3 test cases, demo video, MFA-free reviewer account, immutable origin | Add to phase 6. |
| mcp-layer.md Security notes: Anthropic egress only | OpenAI publishes `openai.com/chatgpt-connectors.json` | Add. |
| mcp-layer.md Activity log | Guidelines require disclosure and user control of per-call logging | Add "clear activity" to the Connected AIs page and a line to the privacy policy. |
| mcp-layer.md Protocol version open point | ChatGPT auth doc cites the 2026-07-28 spec for response validation and 2025-11-25 for CIMD; negotiated protocol version not stated | Still open; **unverified**. |
| Sources: `developers.openai.com/apps-sdk/...` | 301 to `/plugins/...` | Update links. |

## Still unverified

- Exact wording of the risk warning in the Add custom MCP server dialog.
- Contents of `https://chatgpt.com/oauth/{callback_id}/client.json` (needs a real connection's management page).
- Whether Free/Go/Plus users can run a published plugin's write tools; whether "plugin extensions are not available" on Free/Go affects MCP-only plugins.
- Review turnaround time (OpenAI publishes none).
- Whether self-tracked health tables are treated as PHI by review.
- The MCP protocol version ChatGPT's client negotiates at `initialize`.
- Whether ChatGPT accepts the single-quote-wrapped challenge string shown in the auth doc example, or only the bare `Bearer …` string.
