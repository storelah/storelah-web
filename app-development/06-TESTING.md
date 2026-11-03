# 06 · Testing and gates

## Environment rules

- All gates: `CI=1 EXPO_NO_GIT_STATUS=1 … </dev/null`, wrapped in `perl -e 'alarm shift; exec @ARGV' 540 …` (no `timeout` binary on this Mac).
- Long steps (`pnpm install`, `expo export`, `pnpm build`) run in the background and are monitored.
- DB gates source `~/.storelah-mobile-loop/env.gates` and **abort unless the URL is `localhost:5499/storelah_test`** (dev DB on 5434 and another project's on 5432 are live). They are serialised with the `~/.storelah-mobile-loop/db.lock` directory, since a review lane and a task can run at once.
- Simulator gates (G-SIM, G-E2E) are serialised with `~/.storelah-mobile-loop/sim.lock` (one booted simulator, Metro on 8081), kill Metro and `rm -rf ios android` after, and **skip with a logged note** (never fail) when `xcrun simctl list devices available` has no "iPhone 18 Pro".
- Handler tests cannot run under `node:test`: `guardApi` → `headers()` (`src/lib/access.ts:14,43`), `withTenant` → `hasSimulationCookie` (`src/lib/db/client.ts:38`), `audit.ts` all need a Next request. Test lib functions with `tenantId`/`userId`; prove the cookie path with the smoke script.

## Gates

| Gate | Command | Proves |
|---|---|---|
| G-ROOT | `pnpm install --frozen-lockfile --ignore-scripts --prefer-offline && pnpm lint && pnpm exec next typegen && pnpm typecheck` | CI review lint job (`claude-code-review.yml:94-118`) and `tests.yml` `checks` |
| G-BUILD | `pnpm build` (at PR-open for web-touching PRs, background) | `tests.yml` `checks` |
| G-AGENT | `pnpm agent:test` with `TEST_DATABASE_URL` from `env.gates` (28 files; `tenant-isolation.test.ts` runs, otherwise self-skips) | shims changed nothing; new backend tests |
| G-DRIZZLE | `pnpm db:generate`; any new file under `drizzle/` or a prompt in output = fail (except T14b) | enum move produced no diff (`drizzle.config.ts` `strict:true`) |
| G-ISOLATION | `pnpm db:check-isolation` | structural regression only: shared tenants in `auth_users`, RLS enabled, tenant policies, `app_user` role (`scripts/check-isolation.ts:1-13`); reads no app data |
| G-SHARED | `pnpm -F @storelah/shared typecheck && pnpm -F @storelah/shared test` | pure modules, parity tests |
| G-MOBILE | `apps/mobile/scripts/gates.sh`: `tsc --noEmit`, `expo lint`, `jest --ci`, `expo install --check` (advisory WARNING: upstream Expo patch releases trip it; bump deliberately), `expo-doctor` (advisory, logged), `expo export --platform ios` and `--platform android` (separate background steps, output in scratchpad, deleted after) | types, lint, tests, pins, bundling |
| G-PREBUILD | `expo prebuild --platform ios --no-install --clean` (must emit `ios/Storelah/SceneDelegate.swift`), then `--platform android`, then `rm -rf ios android` | config plugins resolve, iOS 27 scene plugin applied |
| G-SIM | in `apps/mobile`, the Rebuild block of `app-commands.md`: `xcrun simctl boot "iPhone 18 Pro"`; `CI=1 npx expo prebuild --platform ios --clean --no-install && (cd ios && pod install)`; `xcodebuild -workspace ios/Storelah.xcworkspace -scheme Storelah -sdk iphonesimulator -destination "name=iPhone 18 Pro" -derivedDataPath ios/build CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO build -quiet`; `npx expo start --dev-client --port 8081` (background); `xcrun simctl install booted ios/build/Build/Products/Debug-iphonesimulator/Storelah.app`; `xcrun simctl launch booted com.storelah.app --initialUrl http://localhost:8081`; after 20 s the app is still running and `xcrun simctl io booted screenshot <scratchpad>/Mn.png` is not the crash/red screen. Never `npx expo run:ios` (misdetects the simulator as a device) | native build, launch on iOS 27 |
| G-E2E | `JAVA_HOME=/opt/homebrew/opt/openjdk@17 ~/.maestro/bin/maestro test -e SESSION_URL="$(pnpm tsx --tsconfig tsconfig.json scripts/mobile-e2e-seed.ts)" apps/mobile/.maestro` after G-SIM's launch (dev client built with `EXPO_PUBLIC_E2E=1`, web on the test DB), only when flows exist | real flows |

## Gates per task type

| Task touches | Gates |
|---|---|
| root deps / lockfile (T13; T01, T20a done in #30) | G-ROOT, G-SHARED or G-MOBILE, `pnpm ls --depth 0` (no root `expo-*`); run alone |
| `packages/shared` + web shims | G-ROOT, G-SHARED, G-AGENT |
| `schema.ts` / enums | + G-DRIZZLE |
| backend routes / lib | G-ROOT, G-AGENT; deletion + auth: + G-ISOLATION |
| `apps/mobile` | G-MOBILE (+ G-PREBUILD when `app.config.ts` or native deps change) |
| capture recorder | G-MOBILE + G-AGENT (`capture-upload.test.ts`) |

## Gates per milestone (before PR open)

Merge parent head → G-ROOT → G-BUILD (web-touching: M1, M2, and any merge bringing them) → G-AGENT → G-SHARED → G-MOBILE (M3+) → G-PREBUILD (M3, M5, M6) → G-SIM (M3+, skippable) → G-E2E (when flows exist, skippable) → push → PR. CI `Tests` workflow checks (`agent-test`, `checks`, `upgrade-path`) must be green before a review lane counts the PR clean.

## Test pyramid

1. **Shared (`node:test` via `tsx`)**: ported outbox, stages, held-reason; `queue-core` card state machine (fake store/transport/clock); `sse` (`retry:`, heartbeats, multi-line, split chunks); `format` (Intl `timeZone`, `formatToParts`, `compact`, stubbed-Intl fallback); `validate-parity` (Ajv vs TypeBox, 40 fixtures, `ok` + coerced value + error strings, both modes, `date`/`date-time`); `tokens-parity` (parses `src/app/tokens.css`); `themeVars` snapshot ×5 palettes; `bento`; `render/*` (fixtures from web `samples`); `days`; `blueprint`; `preview-data` over every seeded spec; `contracts`.
2. **Backend (`node:test`, Postgres 5499)**:
   - `agent/tests/mobile-routes.test.ts`: seed tenant with sample template; `appBundleResponse`, `overviewData`/`componentData` for every type equal `view.load`; three Problem strings → `{ok:false,error}`; `today === localToday()`; cross-tenant lookups null; shapes validate against shared schemas.
   - `account-delete.test.ts`: tenant row gone, every tenant table empty for it, `ai_usage_log.payload` null, S3 seam called with prefix, second tenant untouched.
   - `auth-config.test.ts`: plugin order (`expo()` before `nextCookies()`), `trustedOrigins`, `deleteUser.enabled`.
   - `capture-upload.test.ts` (exists; add the case): synthetic 16 kHz PCM16 WAV with leading `FLLR` chunk passes `checkAudio()` (`src/lib/ingest/upload.ts:131`).
   - Route fixture tests for `ids`/`action` checks: prior statuses and messages identical.
   - `scripts/smoke-mobile.ts` (extends `scripts/smoke.ts`, `assertLocalSeedTarget`, also refuses 5432/5434): mint session via `scripts/dev-session.ts`, start `next dev` on a free port against 5499, curl every new route, the proxy and `delete-user`.
3. **Mobile (jest-expo + RNTL 13.3.3)**: renderers with sample fixtures; state machines (session, dock, outbox, edit mode); API client error map; SSE and AI-SDK stream replay; `useVoiceRoom` with mocked `Room`; sqlite outbox (per-user filter, wipe on sign-out); `groupByDay` + `dayLabel(key, now)` with server `now`; deep links; a11y labels and roles; `dev/session` absent unless `EXPO_PUBLIC_E2E=1`; recorder options snapshot; snapshots per platform.
4. **Bundling and config**: both exports; `expo install --check`; prebuild both platforms; `eas.json` schema validation (no login).
5. **Types**: `tsc` in all three packages; exhaustive renderer map; `Record<CustomIcon,…>`; `Equals<ServerBuildChatMessage, SharedBuildChatMessage>`; `satisfies` on every new response body.
6. **E2E**: Maestro flows below (G-E2E per milestone once written; full run next day).
7. **Feel (device, release build)**: `apps/mobile/MOTION.md` checklist.

## Maestro flows (`apps/mobile/.maestro`)

| Flow | Feature | Steps / assertion |
|---|---|---|
| `sign-in.yaml` | auth | `openLink` `storelah://dev/session?cookie=…` (dev client, `EXPO_PUBLIC_E2E=1`), `tapOn: "Open"` on the system alert → Apps tab visible |
| `apps-grid.yaml` | apps | grid shows seeded apps; tap card → Overview; switch views; filter chip round-trip |
| `capture-text.yaml` | text capture | tap "Aa" → type → send → card "Working out what you said" → "Saved to …" |
| `capture-voice.yaml` | voice capture | grant mic → tap orb → wait 2 s → tap → card reaches saved; held → sheet opens |
| `offline-outbox.yaml` | outbox | airplane mode → text capture → card "waiting" → online → sent |
| `notifications.yaml` | notifications | grouped by day; open row → detail sheet; play audio; unread dot clears |
| `build-adopt.yaml` | build | "+" → pick template → preview → Use this template → app page |
| `settings.yaml` | settings | usage bars; delete account → type DELETE → cancel; sign out warning |
| `data.yaml` | Data, drawers, Settings | `-e EXPENSES=1 -e APP=<slug>`, on an app from `mobile-e2e-seed.ts --expenses`: tabs, search, swipe and Undo, a row's drawer, Fix this row, Connect Claude, Notifications' lines, Home's drawer, an old app's grid |
| `voice-ready.yaml` | voice (dev build) | open voice → connect → "Ready." line appears |

iOS simulator mic uses the Mac input; Android emulator needs host audio input enabled. Deep links: `xcrun simctl openurl storelah://…` raises an "Open in Storelah?" alert simctl cannot tap; from the shell use `simctl launch … --initialUrl` instead.

## CI

`mobile.yml` runs G-SHARED + G-MOBILE on `apps/mobile/**`, `packages/shared/**` (pnpm store + Metro cache cached). `tests.yml` keeps `agent-test`, `checks`, `upgrade-path`. Root scripts exclude new folders so the review lint job stays green. One push per review cycle.
