# 01 · Backend contract

All paths relative to repo root. Implementers read `node_modules/next/dist/docs/` before writing route code (`AGENTS.md`); `RouteContext<"/api/...">` needs `pnpm exec next typegen`.

## Conventions kept

| Concern | Rule | Source |
|---|---|---|
| Errors | `{error}` with 4xx/5xx | most routes |
| Validation failures | `{ok:false, errors[]}` (records); `{ok:false, error}` (fields routes, `src/lib/schema-edit.ts:37`); `{error, errors[]}` (templates) | `src/app/api/records/route.ts`, `collections/[id]/fields/**`, `src/lib/templates/http.ts` `failure()` |
| 429 | `{error, retryAfter, quota?}` + `Retry-After`; 503 when count unreadable | `src/lib/rate-limit.ts:71-85` |
| 401 | "Sign in to continue." | `src/lib/access.ts:112-120` |
| 403 | "Enter the pre-release code to continue." | `src/lib/access.ts:65` |
| Timestamps | ISO strings on the wire (Drizzle `$inferSelect` gives `Date`, `schema.ts:456-461`) | shared DTOs |
| New route shape | `guardApi()` first → `currentTenantId()` (`src/lib/db/tenant.ts:23-30`) → one lib call → `NextResponse.json(body satisfies Static<typeof XResponse>)`; `no-store` on per-user reads | |
| Tenant | never from client (`docs/agents/working-notes.md:73`) | |

## Client error map (`apps/mobile/src/lib/api/client.ts`)

| Status | Action |
|---|---|
| 401 | clear session, go to sign-in |
| 403 pre-release message | invite screen |
| 403 other | read-only banner |
| 409 | show message (build reply running `build/route.ts`, voice session `livekit/token/route.ts:20`) |
| 429 | message + `retryAfter` when present |
| 503 | backoff retry |
| `/api/prerelease/pass` 400 "That code isn't right." / 429 "Too many tries…" (no `retryAfter`) | show verbatim (`src/app/api/prerelease/pass/route.ts:30-39`) |

## 4.1 Routes used as-is (30)

| Route | Use | Source |
|---|---|---|
| `GET/POST /api/auth/[...all]` | sign-in/social, callback, get-session, sign-out, **delete-user** | `src/app/api/auth/[...all]/route.ts:4` |
| `POST /api/prerelease/pass {code}` | signed-in branch admits directly; no pass/claim cookie | `prerelease/pass/route.ts:42-45` |
| `POST /api/waitlist` | invite screen "Join the waitlist" | `waitlist/route.ts:49-80` |
| `POST /api/activity {seconds}` | heartbeat every 60 s | `activity/route.ts:20-47` |
| `PATCH/DELETE /api/apps/[slug]` | color/name/icon; delete by typed name | `apps/[slug]/route.ts:13-62` |
| `PUT /api/apps/[slug]/components/order {ids}` | reorder | `components/order/route.ts:9-19` |
| `POST /api/apps/[slug]/views/design`, `POST .../views` | design view (Qwen), save | `views/design/route.ts:18-40`, `views/route.ts:7-16` |
| `POST /api/build` | AI SDK UI message stream | `build/route.ts:58-142` |
| `POST /api/capture`, `POST /api/capture/warm` | capture (outside proxy), keep STT warm | `capture/route.ts:30-157`, `capture/warm/route.ts:9-14` |
| `GET/POST /api/captures/[id]`, `GET .../events` (SSE), `GET .../audio` (Range) | follow, confirm/discard, playback | `captures/[id]/route.ts:20-66`, `events/route.ts:31-130`, `audio/route.ts:11-47` |
| `GET /api/captures?cursor&app` | logs + recordings, 50/page | `captures/route.ts:7-17`, `src/lib/apps.ts:117-172` |
| `POST /api/records`, `POST /api/records/restore` | add entry, undo | `records/route.ts:11-41`, `records/restore/route.ts:9-17` |
| `GET /api/collections/[id]/rows`, `POST .../records/delete`, `POST .../fields`, `DELETE .../fields/[fieldId]` | My data, structure | `collections/[id]/**` |
| `GET /api/components/[id]/rows`, `DELETE /api/components/[id]` | table paging, delete card | `components/[id]/**` |
| `GET/POST /api/templates`, `GET/DELETE /api/templates/[slug]`, `POST .../adopt|publish|unpublish` | templates | `templates/**` |
| `GET /api/models` | model picker + quotas | `models/route.ts:14-19` |
| `POST /api/livekit/token {captureId?}` | voice session | `livekit/token/route.ts:94-133` |

## 4.2 Additions and changes

| # | Route / change | Files | Lib (DB-testable) | Response |
|---|---|---|---|---|
| 1 | `GET /api/me` (session-only via `getAccess()`, not `guardApi`) | `src/app/api/me/route.ts` | `getAccess()` (`access.ts:46-56`), `env.prereleaseGate()` (`env.ts:166`), `weeklyUsage(userId)` (`rate-limit.ts:91-113`) when admitted | `MeDTO {signedIn, admitted, gate, user:{id,name,email,image,role}, readOnly, usage, aiConsentAt?}`; 401 without session |
| 2 | Account deletion: better-auth `user.deleteUser {enabled, beforeDelete}`; no `DELETE /api/me` | `src/lib/auth.ts`, `src/lib/account-delete.ts`, `src/lib/storage/s3.ts` (+`deleteObjectsByPrefix`; none exists today) | `deleteAccountData(userId, tenantId, deps)`: S3 prefix `${tenantId}/` (ListObjectsV2 + DeleteObjects, paged); owner `db`: `update ai_usage_log set payload=null, error=null where tenant_id=$t or user_id=$u` (`schema.ts:590-612`); `delete from tenants where id=$t` on the owner connection (`tenants` has SELECT-only policy `schema.ts:43-58`; cascades `:71,99,153,178,218,246,295,358,775`). better-auth then deletes sessions/accounts/user (`user_activity_daily`, `admin_audit` actor rows cascade; `ai_usage_daily` stays; `voice_conversations.user_id` set null). No audit row (`admin_audit.admin_id` NOT NULL cascades `:713`); structured `account.deleted` log line | client `authClient.deleteUser()`; social-only users need fresh session (`session.freshAge` 1 day) → app re-signs-in on that error |
| 3 | `GET /api/apps` | `src/app/api/apps/route.ts` | `listApps`, `listCollections` (`src/lib/apps.ts:26,41`) | `{apps: (AppDTO & {collections})[]}` |
| 4 | `GET /api/apps/[slug]` (add GET) | `src/app/api/apps/[slug]/route.ts` | `getAppBundle` (`apps.ts:67`), `activeTheme`, `resolveThemeTokens`, `localToday()` | `{app, collections, components, theme:{name, chart, tokens}, views: APP_VIEWS, today}`; 404 |
| 5 | `GET /api/apps/[slug]/spec` | new | `exportAppSpec` (`src/lib/templates/templates.ts:112`; JSON stand-in for RSC `newAppCard`, `src/app/(app)/build/actions.tsx:35-41`) | `{spec, warnings, skipped}`; 404 `{missing:true}` |
| 6 | `GET /api/apps/[slug]/data?f=…`, `GET /api/components/[id]/data?f=…` | new; `src/lib/component-data.ts` | `overviewData(tenantId, slug, rawF)`, `componentData(tenantId, id, rawF)`: bundle components (already migrated + validated, `apps.ts:76-93`; retired skipped), `parsePageFilters` (`src/lib/page-filters.ts:41`) → `filtersFor`, `viewFor(type).load({tenantId, col, config, filters, today})` in `timeCard` (`src/components/renderer/Renderer.tsx:47-51`); Problem cases (`Renderer.tsx:99-112`) → `{ok:false, error}` same strings | batch `{components:{[id]: {ok:true,data}|{ok:false,error}}, today, filters}`; single `{type, version, data, today, filters}` or 400; `form` → `data:null` |
| 7 | `GET /api/collections/[id]/summary` | new | `countRecords` (`src/lib/records.ts:399`), `pendingEntries` (`apps.ts:181`), `todayEntries` (`src/lib/records.ts`: today's newest `TODAY_ROWS` entries and the day's sum, one SQL read) | `{total, pending, today: {rows, sum}}` |
| 8 | `GET /api/conversations`, `GET /api/conversations/[id]` | new | `listConversations` (`src/lib/conversations.ts:48`), `getConversation` (`:21`), `isConversationId` | `{conversations}`; `{id,title,templateSlug,messages: BuildChatMessage[]}`; 404 |
| 9 | `GET /api/templates?detail=1`; `GET /api/templates/[slug]` + `warnings`; `GET /api/captures` + `now` | edits to `templates/route.ts:13-19`, `templates/[slug]/route.ts:9-16`, `captures/route.ts` | `listPublishedDetails`, `listMineDetails` (`templates/templates.ts:260,275`), `checkTemplateSpec` (`templates/spec.ts:79`), `new Date().toISOString()` (as `notifications/page.tsx`) | additive fields only |
| 10 | `ids` (`order/route.ts:13-16`) and `action` (`captures/[id]/route.ts:43`) checked by shared schemas; same messages. Other inline checks stay (they normalise/ignore, not exact mirrors) | 2 files | `Value.Check` | identical statuses, fixture-tested |
| 11 | `x-client: ios|android` (whitelist, default web) → `ack.ios_capture`/`ack.android_capture` | `capture/route.ts:63`, `src/lib/usage/latency.ts:135,150`, `src/admin-panel/costs/costs-format.ts:75` | `RequestKind` union (`latency.ts:156`); the job-side kinds `ingest.web_text`/`ingest.web_voice` (`src/lib/ingest/capture-jobs.ts:189`) stay web-named unless split too | |
| 12 | `records/route.ts:26` (literal `APP_TZ` duplicate) uses shared `localToday()` | edit | | identical output |
| 13 | Privacy policy `src/app/(marketing)/privacy/page.tsx`, linked from landing footer; names Google sign-in, xAI Grok via OpenRouter, Alibaba DashScope (Qwen), Jev, Railway, MinIO/Railway bucket, Resend; user reviews wording (Q13) | new | | |
| 14 | P1: `auth_users.aiConsentAt` (better-auth additional field, `input:false`) via deliberate `pnpm db:generate`; `POST /api/me/consent` | `auth.ts`, `drizzle/`, new route | | `{ok:true}` |
| 15 | P1: reviewer login, env-gated `REVIEWER_LOGIN=on`: `emailAndPassword {enabled, disableSignUp:true}` + `scripts/reviewer-ensure.ts`; `.env.example`, `docs/setup/railway.md` | `auth.ts`, `env.ts` | | |

**Not changed:** `src/proxy.ts`, `guardApi`, rate limits, `/api/capture` validation (`src/lib/ingest/upload.ts`), SSE, LiveKit token logic (409 copy already device-neutral, `token/route.ts:20`), `agent/`, `.github/workflows/tests.yml`, `claude-code-review.yml`, `claude-fixer.yml`.

## 4.3 Native auth

Today: Google only, `plugins:[nextCookies()]`, no `trustedOrigins` (`src/lib/auth.ts:15-33`); proxy is cookie-presence only (`src/proxy.ts:65-66`); every session read is server-side `auth.api.getSession({headers})` (`access.ts:43`).

```ts
// src/lib/auth.ts
import { expo } from "@better-auth/expo";
export const auth = betterAuth({
  …,
  trustedOrigins: ["storelah://", ...cfg.mobileDevOrigins /* MOBILE_DEV_ORIGINS, dev only; exact exp:// patterns per installed @better-auth/expo docs */],
  socialProviders: {
    ...(cfg.google ? { google: { ...cfg.google, prompt: "select_account" } } : {}),
    ...(cfg.apple ? { apple: { clientId: cfg.apple.clientId, clientSecret: cfg.apple.clientSecret, appBundleIdentifier: "com.storelah.app" } } : {}),
  },
  account: { accountLinking: { enabled: true, trustedProviders: ["google", "apple"] } }, // auth_users.tenantId unique, schema.ts:403
  user: { additionalFields: {…}, deleteUser: { enabled: true, beforeDelete: (user) => deleteAccountData(user.id, user.tenantId) } },
  plugins: [expo(), nextCookies()], // nextCookies last
});
```

- `src/lib/env.ts:141-147` gains optional `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET` (JWT; `scripts/apple-secret.ts` regenerates, expires ≤6 months), `MOBILE_DEV_ORIGINS`, `REVIEWER_LOGIN`.
- Root deps: `@better-auth/expo@1.7.7`, `@better-auth/core@1.7.7` (installed `better-auth` 1.7.7); `peerDependencyRules.ignoreMissing: ["expo-*"]` in `pnpm-workspace.yaml` (plugin peers five `expo-*` packages; already there since T01).
- **Google:** `signIn.social({provider:"google", callbackURL:"/"})` → browser session → server redirects to `storelah://`. No native Google SDK.
- **Apple (P1, env-gated):** `AppleAuthentication.signInAsync` → `signIn.social({provider:"apple", idToken:{token, nonce}})`; `ios.usesAppleSignIn`. Hide My Email relays do not link to Google; sign-in screen says so.
- **apiFetch:** `Cookie: authClient.getCookie()`, `credentials:"omit"`, `x-client`, absolute `EXPO_PUBLIC_API_URL`.
- **Invite:** post `{code}` to `/api/prerelease/pass` with cookie, then refetch `/api/me`. Never use pass/claim cookie path (`prerelease/claim/route.ts:14-23`).
- **Client types:** `inferAdditionalFields<{role; prereleaseAt; tenantId; aiConsentAt?}>` declared in shared; never import `src/lib/auth.ts` into the bundle.
- Admin + simulation stay web-only (`src/lib/admin/simulation-token.ts`); admin row in Settings opens the web via `Linking.openURL`.

## Realtime and streaming contracts

| Stream | Contract | Source |
|---|---|---|
| Capture SSE | `retry: 1000`, `data: <CaptureView>` per change, `: heartbeat` 15 s, re-read 10 s, closes at final state or 5 min | `captures/[id]/events/route.ts` |
| Capture poll | `GET /api/captures/[id]`; `pollDelay` 450 ms ×6 s then 0.7/1.5/3/10 s | `outbox-core.ts:161-168` |
| Upload | multipart `audio` (WAV PCM16 16 kHz mono or MP3, ≤4 MiB, ≤125 s) + `appId` + `key`, or JSON `{text≤2000, appId?, key?}`; key `/^[A-Za-z0-9_-]{8,64}$/`; 202 / 200 duplicate | `capture/route.ts:21-29,150-153`, `src/lib/ingest/upload.ts:19-25,31-72` |
| WAV acceptance | PCM=1, 1 ch, 16000 Hz, 16-bit, byte rate 32000, block align 2; extra chunks (`FLLR`) tolerated; extensible/stereo/44.1k/float → 415 | `upload.ts:50-72` |
| Build chat | AI SDK UI message stream; body `{id, message (newest), model?, template?}`; tool outputs via `addToolOutput` | `build/route.ts:58-142`, `src/components/BuildPrompt.tsx:142-146` |
| Voice | LiveKit room; `ingest.events` + `lk.transcription` text streams; RPCs `ingest.confirm|undo|reassign_table|submit_text|revise` | `agent/contracts.ts:147-197` |

## Shared package contents (`packages/shared`, `@storelah/shared`)

`"type":"module"`, `exports {"./*": "./src/*.ts"}`, `sideEffects:false`, strict tsconfig `lib:["es2023"]`, tests `node:test` via `tsx`. Deps: `@sinclair/typebox ^0.34.52`, `zod ^4.6.5` (`build/structure.ts` only). **Ajv never enters shared.**

| Shared path | From | Notes |
|---|---|---|
| `domain/enums.ts` | `schema.ts:61-62,131-144,265-277,383-384,748-756` | `schema.ts` imports back; G-DRIZZLE proves no diff (R9 fallback: literal tuples + equality test) |
| `domain/limits.ts` | `src/lib/limits.ts:9-18`, `src/lib/record-limits.ts:13-47` messages | |
| `domain/dto.ts` | `apps.ts:18-24,117-125,174`; `CaptureResult.tsx:10-21`; `capture-jobs.ts:274-321` | ISO strings; `MeDTO`, `ComponentData*`, `OverviewData` |
| `registry/**` | `src/lib/registry/{module,components,types/*,custom,vocab,card,fields,rules,dependents}.ts` | `validate.ts` = seam (strict + coercing; TypeBox impl with `date`/`date-time` formats, Ajv-format error strings); web binds its two Ajv instances (`validate.ts:16,20`) |
| `records/{shape,filters,component-data}.ts` | `records-shape.ts`, `records-charts.ts:72`, result types `records.ts:152-651`, `metrics-data.ts:14-65`, `page-filters.ts` | |
| `format.ts` | `src/lib/format.ts` | Intl hoisted, Hermes fallbacks |
| `capture/*` | `held-reason.ts`, `ingest/stages.ts`, `audio/capture-stage.ts`, `audio/outbox-core.ts` (unchanged), new `sse.ts`, `speech.ts` (`voice/browser-speech.ts` pure half), `queue-core.ts` (`audio/capture-queue.ts` with injected store/transport/follow/emit/clock) | |
| `render/*` | pure halves of `CustomComponent.tsx:52-350`, `GoalComponent`, `BurndownComponent`, `SummaryCard`, `CalendarComponent`, `UpcomingComponent`, `KanbanComponent`, `HeatmapComponent`, `color-card.tsx`, `views/choices.ts`, `apps.ts` `fullTableConfig` | |
| `logs/days.ts` | `src/app/(app)/notifications/days.ts` | `groupByDay(items, at)`, `dayLabel(key, now)`, `dayKey`, `timeOfDay` |
| `voice/contracts.ts` | `agent/contracts.ts` wire half, `Field` → `FieldLike` | |
| `templates/*` | `src/lib/templates/{spec,sample,preview-data}.ts`, `components/templates/{describe,gallery}.ts` | split `spec.ts:15` off `ai/blueprint.ts` first |
| `build/*` | `ai/blueprint.ts:24-123`, `ai/need.ts`, `ai/structure.ts`, tool schemas, `BuildChatMessage` | |
| `layout/{bento,heat-scale}.ts` | `renderer/bento.ts`, `heat-scale.ts:17-34` | |
| `app/{views,app-icons}.ts` | `src/lib/views.ts`, `src/lib/app-icons.ts` | |
| `theme/{tokens,palettes}.ts` | `src/app/tokens.css:5-38`, `(app)/globals.css` motion values, `echarts-base.ts` colour constants, `src/lib/themes.ts` | `resolveThemeTokens(theme)`; web keeps `themeCss`/`themeVars` over it |
| `api/{contracts,routes,errors}.ts` | new | request/response TypeBox schemas for every route above |

**Shim rule:** every moved file becomes `export * from "@storelah/shared/..."`; `agent/contracts.ts` re-exports; `src/lib/audio/capture-queue.ts` becomes the browser adapter (IndexedDB, `EventSource`, `window` events). Client value imports of `@/lib/db/schema` (`AppCard.tsx:6`, `AppHeader.tsx:13`, `SchemaEditor.tsx:6`, `PublishTemplateSection.tsx:13`, `components/templates/links.ts:2`, `gallery.ts:6`, `ai/structure.ts:8`, `templates/spec.ts:16`) switch to shared enums.

**Not shared:** `access.ts` (`next/headers`), `browser-storage.ts`, `conversation-events.ts`, `ai/*`, `ingest/*` (except listed pure files), `usage/*`, `admin/*`, `db/payload-tables.ts`, `view-icons.ts` (per-platform, keyed by shared `VIEW_ICONS`).
