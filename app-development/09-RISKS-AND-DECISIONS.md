# 09 · Risks, decisions, open questions

## Decisions taken

| Topic | Choice | Why / source |
|---|---|---|
| Build approach | Full native (supersedes WebView-first `todo-for-web-to-app-migration.md:3-5,41-50`) | user request |
| PRs | 6 milestone PRs, every one with base `main` (no stacked PRs; a milestone may branch from its parent's head); the orchestrator opens each PR at its `Tnn-open` row; review lanes have no dependents | graph never stalls on CI; small diffs get real reviews |
| Auth transport | Cookie header via `@better-auth/expo`, not bearer | `src/proxy.ts:65` is cookie-presence only; `access.ts:43` unchanged |
| Pre-release | sign in first, then `POST /api/prerelease/pass` signed-in branch | `prerelease/pass/route.ts:42-45`; pass cookie not kept by Expo |
| Account deletion | better-auth `user.deleteUser` (`/api/auth/delete-user`, in 1.7.7) + `beforeDelete` → `deleteAccountData`; no `DELETE /api/me` | `tenants` SELECT-only policy (`schema.ts:43-58`) → owner-connection delete, cascades (`:71,99,153,178,218,246,295,358,775`) |
| Backend tests | lib functions with `tenantId`/`userId` on throwaway DB; handlers are glue; cookie path via smoke script | `guardApi` → `headers()` (`access.ts:14,43`), `withTenant` → `hasSimulationCookie` (`client.ts:38`) throw outside Next |
| Validator | shared seam, strict + coercing; TypeBox impl with `date`/`date-time` formats, Ajv-format errors; server authoritative | two Ajv instances (`validate.ts:16,20`), formats `fields.ts:31,33`; Ajv `new Function` on Hermes |
| Write-route contracts | shared schemas for typing; only `ids` (order PUT) and `action` (captures POST) replaced server-side | other checks normalise/ignore |
| Overview data | batch `GET /api/apps/[slug]/data` + single `GET /api/components/[id]/data` | one skeleton phase, not 10 requests |
| Calendar `month` param | dropped | web shows current month only (`CalendarComponent.tsx:14`) |
| Android audio | iOS first; `@siteed/expo-audio-studio` 3.2.2 gated (T38b); mic hidden on Android until WAV fixture passes; server m4a parked | server accepts PCM16 16 kHz WAV or MP3 only (`src/lib/ingest/upload.ts:31-72,135-137`) |
| Recording lifecycle | background/interruption ≥300 ms → stop and send, else discard; no background recording | close to web (`CaptureDock.tsx:211-224`: page hidden mid-recording → send, unmount → discard; the ≥300 ms threshold is native-only); avoids background-audio review |
| Push, widgets | P2 | new RLS table + sender untestable on simulator |
| Dark mode | light-only v1, semantic tokens | no dark design exists |
| Sheets | native `formSheet`; no gorhom | HIG; one fewer native dep |
| Sign in with Apple | `expo-apple-authentication` → `signIn.social({provider:"apple", idToken})`; server env-gated; P0 for submission, P1 for simulator | Guideline 4.8 |
| App Review access | env-gated reviewer login (P1) or `PRERELEASE_GATE=off` / code in Review Notes; "Invite code" label | Guidelines 2.1 / 2.2 |
| AI consent | one-time consent step naming processors; kv P0, `auth_users.aiConsentAt` P1 | Guideline 5.1.2(i) |
| Privacy policy | `(marketing)/privacy` page linked from sign-in + Settings, P0 | Guideline 5.1.1(i), Play Data safety |
| Review loop | two clean reviews in a row per PR (a streak of 1 gets a confirming rerun in the morning); ≤2 lanes; `Tests` green; children take parent commits only by merge commit (parent → child cascade at prepare, PR open and each lane cycle); PR base checked to be `main` | shared subscription; `cancel-in-progress` (`claude-code-review.yml:54-62`) |
| Overnight DB | throwaway Postgres 5499 (`storelah-test-pg`); every DB gate refuses other host:port | dev DB 5434 and another project's 5432 live |
| Shared test runner | `node:test` via `tsx` | matches `agent/tests` (`agent:test`, `package.json:41`) |
| Upload | `expo-file-system/legacy` `uploadAsync` MULTIPART (BACKGROUND on iOS; Android resumes on foreground) | verified export in 57.0.7 |
| Bundle id | `com.storelah.app` both platforms | Q2 |
| Styling | `StyleSheet` + typed tokens, no NativeWind | NativeWind 4 is Tailwind v3 line; web is Tailwind v4 |
| Gesture handler | v2 builder API (~2.32.0) | SDK 57 pin |
| RNTL | 13.3.3 | 14.x needs `test-renderer` |
| Baseline | PR #30 (`feat/mobile-app-foundation`) is merged; M1 starts from `main`; M3 is a new branch `feat/mobile-m3-foundation`; every PR base is `main` | user rule: no stacked PRs; you approve every PR in the morning |
| iOS 27 launch | `apps/mobile/plugins/with-scene-lifecycle.js` adopts the UIScene life cycle (SceneDelegate) | iOS 27 asserts at launch without it; SDK 57 template predates it |
| Simulator builds | prebuild + `xcodebuild` + `simctl install/launch --initialUrl` (`app-commands.md`), iPhone 18 Pro, DeviceHub | `npx expo run:ios` misdetects the simulator as a device on Xcode 27 |

## Not built

Bearer auth; client-side AI; client SQL; presigned S3 uploads; server m4a transcoding; tRPC; new DB tables; CORS changes; WebView; `/docs`; admin, simulation, Payload.

## Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | better-auth origin check rejects native callback or `exp://` dev origins | T13 `trustedOrigins` + curl check; patterns from installed `@better-auth/expo` docs |
| R2 | Simulator WAV is extensible, 44.1 kHz or float → 415 (`upload.ts:50-72`) | pinned recorder options, FLLR fixture, real fixture next day; fallback on-device PCM16 16 kHz re-encode |
| R3 | Android cannot write WAV with expo-audio | gated T38b; mic hidden on Android until proven |
| R4 | Hermes: Ajv `new Function`, Intl gaps (`format.ts:9,20,31,76,100-103`), stream primitives | TypeBox seam + parity test; hoisted Intl with fallbacks; polyfills; first simulator run is the real check |
| R5 | Duplicate React (root 19.2.8 vs SDK 19.2.3) or pnpm resolution in Metro | no React in shared; default Metro first; `expo export` gate; `.npmrc node-linker=hoisted` last resort |
| R6 | Root `pnpm install` on Railway and `tests.yml` pulls Expo deps | done in T01: `railpack.json` and `tests.yml` install `--filter storelah` (not `storelah...`: shared's `eslint-config-expo` dev dep pulls Expo), and `pnpm-workspace.yaml` overrides stop the shared lockfile giving web deps Expo optional peers; `packageManager` stays pinned |
| R7 | Root lint picks up `.claude/worktrees` | fixed in #30: `.claude/**` ignored by lint, tsconfig and `.gitignore` |
| R8 | Reviewer timeout, cancel-on-push restarts, subscription usage | 6 PRs, batched pushes, ≤2 lanes, usage-limit errors sleep |
| R9 | drizzle-kit cannot load shared TS from `schema.ts` | keep literal tuples + equality test |
| R10 | SSE bus is in-process (`src/lib/ingest/capture-events.ts:8-11`) | polling fallback + 10 s re-read exist |
| R11 | LiveKit needs a dev build | lazy import, jest mock, export gate; G-SIM builds the dev client locally; Voice is Tier B |
| R12 | Deletion scope and legal content | `account-delete.test.ts` asserts emptiness + payload nulling; privacy wording reviewed by user (Q13) |
| R13 | Mac sleeps or drains | preflight requires AC; user starts `caffeinate` (preflight warns if missing); lid open |
| R14 | Disk (102 GB free; each G-SIM build adds a few GB of `ios/build`) | ≥25 GB preflight, stop below 8 GB; G-SIM and G-PREBUILD `rm -rf ios android` after; exports in scratchpad; stale worktree cleanup optional |
| R15 | 10-minute shell cap, no `timeout` | `perl alarm`, background monitors, `wait` in 540 s slices |
| R16 | Permission prompts block unattended work | pre-sleep probe + allow rules; denials pause, never fail |
| R17 | Destructive tests hit dev DB (5434) or other project's (5432) | 5499 only; every DB gate and smoke aborts otherwise |
| R18 | Big tasks exceed `maxRounds` (1 implementation + 3 fix rounds) | ≤400 lines; planner splits; parked Tier A retried once |
| R19 | Custom tab bar vs HIG; light-only | documented; `NativeTabs.BottomAccessory` experiment later |
| R20 | Google OAuth from a device over LAN | tunnel or dev session link (runbook Path B) |
| R21 | Fonts not fetched overnight | system fallback; Geist Tier B |
| R22 | Little visual verification overnight | snapshots, HIG verifier, G-SIM launch screenshot per milestone, G-E2E once flows exist; morning simulator session is the first real visual pass |
| R23 | Xcode 27 / iOS 27 tooling: `expo run:ios` broken, `simctl openurl storelah://` blocked by an untappable alert, scene life cycle mandatory | `app-commands.md` build path; `--initialUrl`; keep `with-scene-lifecycle.js`; G-SIM skips (never fails) when the simulator is unavailable |

## Open questions (defaults in brackets)

1. Google OAuth in dev: localhost for simulator, tunnel or staging for device? [localhost; tunnel for device]
2. Bundle id `com.storelah.app`, name "Storelah"? [yes]
3. Apple developer account exists? [not yet; Apple stays env-gated]
4. Android audio: PCM recorder library or server m4a? [library; revisit after iOS]
5. Dark mode light-only v1? [yes]
6. Account deletion keeps `ai_usage_daily` and nulled `ai_usage_log` rows for accounting? [yes]
7. Overnight DB on 5499? [yes; pruning stale worktrees optional]
8. M1 from `main`, M3 on new `feat/mobile-m3-foundation`, every PR based on `main`; morning merge PR-1 … PR-6 in order? [yes; settled: PR base is always `main`]
9. Capture: stop-and-send on background/interruptions, no background recording? [yes]
10. Push notifications and widgets post-MVP? [yes]
11. `.claude/` added to `.gitignore`? [yes, in #30]
12. App follows `docs/design/design-system.md` (white, Geist), not `ui-libraries.md`? [yes]
13. Privacy policy and AI-consent wording: agent drafts, you review before launch? [yes]
14. Reviewer login for App Review via env-gated email/password? [yes, Tier B]
15. Railway and CI install filtered to `storelah...` if deploys slow? [yes, after measuring]
