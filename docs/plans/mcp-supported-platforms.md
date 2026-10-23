# MCP: supported platforms

Which AI clients can connect to a person's Storelah data, how each one connects, and what our server does for it. Companion to [mcp-layer.md](mcp-layer.md). Checked 2026-10-22 against vendor docs; details and links per client are in the research files: [Claude](../research/mcp-claude-connectors.md), [ChatGPT and Codex](../research/mcp-chatgpt-connectors.md), [everyone else](../research/mcp-other-clients.md).

Server: `https://www.storelah.com/mcp`, Streamable HTTP, OAuth 2.1 with PKCE S256, client identity by Client ID Metadata Document (CIMD) or Dynamic Client Registration (DCR), access tokens bound to the `/mcp` resource.

## Who can connect today

| Client | Who can add it | How | Client identity | Fit for our users |
| --- | --- | --- | --- | --- |
| Claude (web, Desktop) | Free (one custom connector), Pro, Max; Team and Enterprise via an Owner | Our "Add to Claude" button opens the prefilled dialog; or Customize → Connectors → Add custom connector → paste URL | CIMD | **Primary.** Works for consumers today |
| Claude mobile, Cowork | anyone who added it on web or Desktop | uses the same connector | same | yes, after adding on web |
| Claude Code | anyone | `claude mcp add --transport http storelah https://www.storelah.com/mcp`, then `/mcp` to sign in | CIMD, loopback redirect | developers |
| ChatGPT (web) | Business, Enterprise, Edu (full); Pro (read only). Free, Go, Plus: only once our plugin is in OpenAI's directory | chatgpt.com/plugins → + → Add custom MCP server | CIMD (`https://chatgpt.com/oauth/client.json` when we return `iss`) or DCR | **Blocked for most consumers until listed** |
| Codex | Codex users | `codex mcp add --url https://www.storelah.com/mcp` or `config.toml` | CIMD `https://chatgpt.com/oauth/codex/client.json`, loopback | developers |
| Gemini app | US personal accounts, 18+, English; plan not stated | gemini.google.com → Connected apps → Add a custom app (web only), then `@` in chat | DCR | **Not available in Malaysia or Singapore** |
| Gemini CLI | anyone | `httpUrl` in settings; OAuth on 401 | DCR, `http://localhost:<port>/oauth/callback` | developers |
| Antigravity | anyone | `serverUrl` (not `url` or `httpUrl`) | DCR, `https://antigravity.google/oauth-callback` | developers |
| Gemini Code Assist | any edition | `httpUrl` + headers only, no OAuth | n/a | no |
| Gemini Enterprise | admins, Pre-GA | admin-registered static client | static client only | no (needs a static client we don't offer) |
| Cursor | anyone | config or install deep link | DCR; `https://www.cursor.com/agents/mcp/oauth/callback`, `http://localhost:8787/callback` | developers |
| VS Code (Copilot) | anyone | `vscode:mcp/install` link or `mcp.json` | CIMD preferred, DCR | developers |
| Zed | anyone | `url` in settings | CIMD preferred, DCR | developers |
| Devin Desktop (Windsurf) | anyone; 100-tool cap | `serverUrl` | OAuth; DCR unstated | to verify |
| JetBrains AI Assistant | anyone | `url` only | no OAuth support | no |
| Perplexity | Pro, Max, Enterprise | custom remote connector | DCR | yes, for paid users |
| Mistral Le Chat | admins, beta | connector settings | DCR | later |
| Raycast | Pro | MCP settings | DCR | later |
| Grok | all users | grok.com/connectors | undocumented | to verify |
| Copilot Studio / M365 Copilot | makers / admins | wizard / federated connector | DCR / static client | no |
| Qwen chat, DeepSeek, Kimi, Poe, Meta AI apps | none found | — | — | no. Qwen Code CLI works (DCR); QwenWork takes static headers only |

**Takeaway.** Claude is the one consumer client that works today in our market. ChatGPT reaches consumers only through its plugin directory. Gemini's consumer app is US-only. Everything else is a developer or paid power-user tool, and our DCR fallback covers almost all of them.

## Why we support both CIMD and DCR

DCR is the common denominator: a server with DCR only breaks none of the clients above, because every CIMD client falls back to DCR. A server with CIMD only breaks Gemini (app, CLI, Antigravity), Cursor, Perplexity, Mistral, Raycast, Copilot Studio and Qwen Code. CIMD is still first, because Claude registers a new DCR client on every fresh connection and the 2026-07-28 spec deprecates DCR.

## What the server does for them

| Requirement | Needed by | Where |
| --- | --- | --- |
| Streamable HTTP, POST, one public HTTPS URL, no cross-host redirect, IPv4 | all | `src/app/mcp/route.ts`, Railway |
| Accept 2025-era `initialize` as well as 2026-07-28 | Claude hosted, ChatGPT | SDK `legacy: "stateless"` |
| 401 + `WWW-Authenticate: Bearer resource_metadata=…` before any MCP handling | Claude, ChatGPT, all spec clients | `requireMcpAuth` |
| Protected-resource and authorization-server metadata at the root well-known paths | all | root route handlers forwarding to Better Auth |
| PKCE S256, `iss` on authorization responses | all; ChatGPT's stable client id depends on `iss` | Better Auth |
| CIMD with `client_id_metadata_document_supported` and `none` | Claude, Claude Code, ChatGPT, Codex, VS Code, Zed | `@better-auth/cimd` |
| DCR with loopback and custom-scheme callbacks | Gemini, Cursor, Perplexity, Mistral, Raycast, older Claude Code | `mcp({ allowDynamicClientRegistration, clientRegistrationDefaultApplicationType: "infer" })` |
| `resource` sent by the client, so the token is a JWT for `/mcp` | all; a client that omits it cannot use the server | Better Auth |
| Rotating refresh tokens, `invalid_grant` when dead, `offline_access` in the authorization-server metadata | Claude, ChatGPT | Better Auth |
| Tool `title`, all annotation hints, read and write in separate tools, names ≤ 64 characters | Claude directory, ChatGPT | tool registry |
| `get_profile`, `search`, `fetch`, `_meta["mcp/www_authenticate"]` (array of challenge strings, in band, ChatGPT clients only) | ChatGPT | step 4, `src/lib/mcp/chatgpt-tools.ts`, `src/lib/mcp/challenge.ts` |
| `private_key_jwt` client assertions verified against the client's `jwks_uri` (ChatGPT's CIMD declares it; advertising only `none` would not make it a public client) | ChatGPT | Better Auth, checked by `pnpm mcp:check` |
| Results under ~150k characters (Claude) and 25k tokens (Claude Code) | Claude | 50-row pages |
| OAuth endpoints answer in under 10 s, refresh under 30 s | Claude | no upstream calls on those endpoints |

## Distribution

| Channel | Requirement | Status |
| --- | --- | --- |
| Claude directory | paid Claude plan; privacy policy URL, support contact, icon, categories, example prompts, test account with populated data, public docs page | after production deploy |
| ChatGPT plugin directory | identity verification, domain token at `/.well-known/openai-apps-challenge`, website, support, privacy and terms URLs, test cases, demo video, reviewer account without MFA | after production deploy; the only consumer path for ChatGPT |
| Claude plugin (connector plus a skill that teaches the data model) | Pro and above see directory plugins; installing does not connect, the user still connects from the plugin's Connectors tab | after launch, for answer quality |
