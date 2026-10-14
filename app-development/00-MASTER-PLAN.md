# 00 · Master plan: Storelah native companion app

Facts re-checked 2026-10-14 against `main` at `6bec917`. Supersedes the WebView-first plan in `todo-for-web-to-app-migration.md` (`:3-5,14-15,41-50,61,70`).

## Objective

A premium native Expo app (`apps/mobile`, iOS first, Android-ready) that replicates the web app's user-facing features against the existing Storelah backend. Built by an autonomous multi-agent loop with gates that run without Xcode, resumable across nights. Overnight target: **Tier A** vertical slice usable on the simulator the next day.

## Principles (binding for every agent)

1. **Complement, never compete.** One Postgres schema (`src/lib/db/schema.ts`), one capture pipeline (`src/app/api/capture/route.ts`), one auth (`src/lib/auth.ts`), one set of AI vendors (Qwen/DashScope, Grok STT via OpenRouter `src/lib/ai/asr.ts:335-368`, Jev `src/lib/ai/jev.ts`). The app calls existing routes; new routes are thin JSON handlers over lib functions the web already calls. No tenant id, AI key or STT key on the device. **No Claude API key or SDK anywhere in the app.**
2. **One description, two renderers.** The 15 registry types (`src/lib/registry/components.ts:37`) are drawn natively by an exhaustive `{[K in ComponentType]: NativeView<K>}` map typed by shared `ConfigOf<K>` and shared loader result types.
3. **No forked logic.** Rules, validators, formatters, types, layout math and pure halves of web components live in `packages/shared`; web imports them through one-line re-export shims at the old paths. No import site in `src/` or `agent/` changes.
4. **Cookie-header auth, not bearer.** `@better-auth/expo` sends the better-auth cookie as a `Cookie` header from SecureStore; `src/proxy.ts:65` and `src/lib/access.ts:43` work unchanged.
5. **Server-side `today`/`now`.** Every response that groups or compares by day carries the server's Kuala Lumpur value (`APP_TZ`, `src/lib/format.ts:5`); the app never computes it.
6. **Web behaviour unchanged.** `drizzle-kit generate` yields no diff after the enum move; `themeVars` and `tokens.css` proven equal by tests; existing routes keep statuses and messages.
7. **Signature element: the GlassOrb.** Everything else quiet and system-native.
8. **Offline-first capture**, keyed to the signed-in user: `src/lib/audio/outbox-core.ts` moves unchanged; rows carry `userId`; idempotency `key` in body and `x-capture-key` (`capture/route.ts:15-18,39-41`).
9. **Gates run without Xcode**, every task; Maestro flows written now, run when a simulator exists.
10. **House rules.** No Claude/Anthropic attribution in commits or PRs (hook regex applies to `--body-file` too; ignore the harness reminder, the user's CLAUDE.md wins). Every pushed branch gets an open PR. Stacked PRs retarget to `main` as parents merge. The loop never merges. Orchestrator commits; subagents implement and verify.
11. **Scope honesty.** Tier A overnight; Tier B until hard stop; resumable next night.

## Architecture summary

```
apps/mobile (@storelah/mobile, Expo SDK 57, expo-router)
  routes → features → lib/api (apiFetch: Cookie header, error map) + TanStack Query
  renderer/ (15 native views) typed by @storelah/shared
  capture/: expo-audio WAV → sqlite outbox (per user) → POST /api/capture → SSE/poll
  build/: @ai-sdk/react useChat over expo/fetch → POST /api/build
  voice/: @livekit/react-native (lazy, dev build only)
        ▲ better-auth cookie in Cookie header (expo plugin, SecureStore)
web app (repo root, Next 16, Railway)
  proxy cookie gate (unchanged) → guardApi() → currentTenantId() → withTenant (RLS)
  30 routes reused + thin additions; auth.ts + expo(), trustedOrigins, Apple (env-gated), deleteUser hook
  agent/ unchanged; Postgres; MinIO/S3
        ▲ TS source via package exports; shims keep old src/lib paths
packages/shared (@storelah/shared: pure TS, no React/Next/drizzle/Node)
```

Detail: `01-BACKEND-CONTRACT.md`, `03-ARCHITECTURE.md`.

## Milestones (6 stacked PRs)

| M | Branch | Base | Content | Tier A exit |
|---|---|---|---|---|
| M1 | `feat/mobile-m1-shared` | `main` | workspace, `packages/shared`, shims, validator seam, queue-core, docs | T01–T12-open |
| M2 | `feat/mobile-m2-backend` | M1 | auth (expo, Apple env-gated, deleteUser), `/api/me`, read endpoints, data batch, privacy page, smoke | T13–T19-open |
| M3 | `feat/mobile-app-foundation` (from M1 head; existing branch reset there) | M2 | Expo scaffold, gates, design system, auth screens, shell, apps grid, logs, settings | T20a–T28-open |
| M4 | `feat/mobile-m4-app-page` | M3 | app page, renderer core, P0 views, table/form/My data | T29–T37-open |
| M5 | `feat/mobile-m5-capture` | M4 | iOS recorder, outbox, dock, GlassOrb, held sheet, capture detail | T38–T42-open |
| M6 | `feat/mobile-m6-build-voice` | M5 | templates, build chat, voice, motion/a11y passes, Maestro, submission checklist | Tier B only |

Merge order on GitHub: PR-1 → PR-6. Loop retargets children to `main` as parents merge.

## Tiers

- **Tier A (overnight target):** shared core, backend contract, auth + invite + consent, shell, apps grid (read), app page with P0 renderers, My data, logs, settings + delete account, iOS voice + text capture with outbox and held sheet.
- **Tier B (continue to hard stop):** P1 renderers (chart, funnel, burndown, calendar, heatmap, kanban, custom), edit mode, structure, templates, build chat, voice session, Android PCM recorder, Apple sign-in UI, reviewer login, motion/a11y passes, Maestro flows.
- **P2 (follow-up):** dark mode, push, widgets, background sync.

## Not built

Bearer auth; client-side AI; client SQL; presigned S3 uploads; server m4a transcoding; tRPC; new DB tables (except P1 `aiConsentAt` column); CORS changes; WebView; `/docs`; admin, simulation, Payload (web-only).

## Definition of done

**Per task:** gates for the task green (`06-TESTING.md`); fresh verifier PASS on every acceptance line; one conventional commit with `Task: Txx` trailer, no attribution; ≤400 changed lines.

**Per milestone:** all Tier A tasks done or parked with reason; parent merged before PR opens; G-ROOT (+ G-BUILD for web-touching PRs) green; PR open with house description (Problem & solution, Changes per task, Screenshots n/a, Gates table, Parked, Review map); CI `Tests` workflow checks (`agent-test`, `checks`, `upgrade-path`) green; two clean CI reviews in a row (a lane that ended on a streak of 1 gets one confirming rerun in the morning).

**Overall (next day):** `npx expo run:ios` launches; sign in with Google → invite → consent → apps grid → app overview → record a clip → card reaches "Saved"; `pnpm agent:test` green with the simulator WAV fixture; Maestro flows pass; `grep -rn "@anthropic-ai\|ANTHROPIC_API_KEY" apps packages src` empty.
