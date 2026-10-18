# 07 · Task graph (consumed by the overnight loop)

## Conventions

- One conventional commit per task: `<type>(<scope>): <title>\n\n<what and why>\n\nTask: Txx`. No `Co-Authored-By`, no "Generated with", checked against `co-authored-by:.*(claude|anthropic)|generated with \[?claude|claude\.com/claude-code|noreply@anthropic\.com`.
- ≤400 changed lines per task (planner splits otherwise). Gates before commit (`06-TESTING.md`).
- `depends_on` must be `done`. The lockfile is settled by #30. T13 changes it for the root `@better-auth/expo`/`@better-auth/core` 1.7.7 and runs alone. Any task may bump Expo patch versions (`npx expo install --fix` in `apps/mobile`) as its own commit; never an SDK (major) bump.
- **Baseline:** PR #30 (`feat/mobile-app-foundation`: workspace, `packages/shared` skeleton, `apps/mobile` scaffold, gates, `mobile.yml`, these docs) is merged; M1 starts from `main`. A title starting `**done in #30**` is satisfied by `main`: status `done`, commit = #30's merge commit, never run. A title starting `**narrowed by #30**` lists only the remainder and runs normally.
- Every milestone PR targets `main` (`--base main`; no stacked PRs). A heading's "from" names the branch it starts from; its PR base is always `main`.
- Milestone branches never amended, rebased or force-pushed. A child takes new parent commits only by merge commit (the parent → child cascade, `05-ORCHESTRATION.md` §4).
- Lanes **S** shared, **B** backend, **Ma/Mb** mobile group work by area. The loop runs a milestone's tasks one at a time, in table order, in that milestone's worktree `~/wt/Mn`; parallelism comes from review lanes running beside the next milestone (`05-ORCHESTRATION.md` §3-4).
- **Tier A** = overnight target; rest is Tier B in parking order. Every transitive dependency of a Tier A task is promoted to Tier A at run start (T08b today).
- `Tnn-open` rows mark where the orchestrator opens the milestone PR; they are not run as tasks. `depends_on` is `—` (none) or a comma-separated id list.
- Gates are named inside the acceptance cell (`G-*` from `06-TESTING.md`, plus any literal command there).
- Skill keys: **V** `vercel-react-native-skills`, **A** `animate-expo`, **R** `react-native-best-practices`, **D** `apple-design` (verifier), **I** `ios-design-agent-skill` + `apple-design` (implementer, polish pass), **N** read `node_modules/next/dist/docs/` + `docs/agents/working-notes.md` + relevant `docs/architecture/*.md`, **SEC** security-review lens (verifier).

## M1 shared: `feat/mobile-m1-shared` from `main` → PR-1 → `main`

| id | lane | tier | title | depends_on | files | acceptance | skill |
|---|---|---|---|---|---|---|---|
| T01 | S | A | **done in #30** Workspace wiring, shared skeleton, root deps, ignores, `transpilePackages`, `.gitignore`, `mobile.yml` (shared gates), lockfile | — | `pnpm-workspace.yaml`, `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `eslint.config.mjs`, `next.config.ts`, `.gitignore`, `.github/workflows/mobile.yml`, `packages/shared/{package.json,tsconfig.json,src/index.ts,test/smoke.test.ts}`, `railpack.json`, `.github/workflows/tests.yml` | G-ROOT; G-SHARED (one smoke test); `pnpm ls --depth 0` no `expo-*`; no `drizzle/` change | N |
| T03 | S | A | Enums, limits, DTOs → shared; `CaptureResponse` moved from `CaptureResult.tsx:10-21` + re-export; `schema.ts` imports enums + `FieldOptions` | T01 | `packages/shared/src/domain/*`, `src/lib/db/schema.ts`, `src/lib/limits.ts`, `src/lib/record-limits.ts`, `src/components/CaptureResult.tsx` | G-ROOT; G-DRIZZLE; G-AGENT (fallback R9) | N |
| T08a | S | A | Theme tokens, palettes, `resolveThemeTokens`; `themes.ts` wrapper; tokens-parity; `themeVars` snapshot ×5 | T03 | `packages/shared/src/theme/*`, `src/lib/themes.ts`, `packages/shared/test/tokens-parity.test.ts` | G-ROOT; G-SHARED | N |
| T04 | S | A | Format, records shape, filters, views, app-icons → shared; `records/route.ts:26` uses `localToday()`; Intl tests | T03 | `packages/shared/src/{format.ts,records/{shape,filters}.ts,app/*}`, `src/lib/{format,records-shape,page-filters,views,app-icons}.ts`, `src/app/api/records/route.ts` | G-ROOT; G-SHARED; G-AGENT | N |
| T05a | S | A | Registry move (module, components, types/*, custom, vocab, card, fields, rules, dependents) with shims; client value imports of `@/lib/db/schema` fixed | T04 | `packages/shared/src/registry/**`, `src/lib/registry/**`, `AppCard.tsx`, `AppHeader.tsx`, `SchemaEditor.tsx`, `PublishTemplateSection.tsx`, `components/templates/{links,gallery}.ts`, `src/lib/ai/structure.ts`, `src/lib/templates/spec.ts` | G-ROOT; G-AGENT; `grep -rn 'from "@/lib/db/schema"' src/components src/lib/ai/structure.ts src/lib/templates/spec.ts` → type-only | N |
| T06 | S | A | held-reason, stages, capture-stage, outbox-core (unchanged), `sse.ts`, `speech.ts` → shared; shims; ported tests | T04 | `packages/shared/src/capture/*`, `src/lib/{held-reason,ingest/stages,audio/capture-stage,audio/outbox-core}.ts`, `src/components/voice/browser-speech.ts` | G-ROOT; G-SHARED; G-AGENT | N |
| T10 | S | A | `api/{contracts,routes,errors}.ts`, `records/component-data.ts` | T03,T04,T05a,T06,T08a | `packages/shared/src/api/*`, `packages/shared/src/records/component-data.ts`, `test/contracts.test.ts` | G-SHARED; every §4 route has request + response schema with `Static` types | N |
| T05b | S | A | Validator seam (strict + coercing; `FormatRegistry` date/date-time; Ajv error-string mapping); web binds both Ajv instances; parity test | T05a | `packages/shared/src/registry/validate*.ts`, `src/lib/registry/validate.ts`, `test/validate-parity.test.ts` | G-SHARED; G-AGENT; parity on 40 fixtures | N |
| T08c | S | A | Pure render + logs logic → `shared/render/*`, `shared/logs/days.ts`, `fullTableConfig`; web imports shared | T05a,T04 | `packages/shared/src/{render,logs}/*`, `src/components/renderer/**` (pure halves), `src/app/(app)/notifications/days.ts` (was logs/days.ts), `src/lib/apps.ts` | G-ROOT; G-SHARED; web snapshot unchanged (`next build` at PR-open) | N |
| T06b | S | A | `capture/queue-core.ts` with injected store/transport/follow/emit/clock; `capture-queue.ts` → browser adapter; tests | T06,T10 | `packages/shared/src/capture/queue-core.ts`, `src/lib/audio/capture-queue.ts`, `test/queue-core.test.ts` | G-SHARED; G-ROOT; reducer tests cover every card state | N |
| T08b | S | B | Bento, heat-scale pure half, chart colour constants → shared | T08a | `packages/shared/src/layout/*`, `src/components/renderer/{bento,heat-scale,echarts-base}.ts` | G-SHARED; G-ROOT | N |
| T07 | S | B | Templates (spec, sample, preview-data, describe, gallery-pure), blueprint schema/lint, need, structure, `build/tools.ts`; `Equals` assertion | T05a | `packages/shared/src/{templates,build}/*`, `src/lib/templates/*`, `src/lib/ai/{blueprint,need,structure}.ts`, `src/components/templates/{describe,gallery}.ts` | G-ROOT; G-SHARED; `tsx --test agent/tests/templates.test.ts` | N |
| T09 | S | B | Voice contracts → shared; `agent/contracts.ts` re-exports with `FieldLike` | T03 | `packages/shared/src/voice/contracts.ts`, `agent/contracts.ts` | G-ROOT; G-AGENT | N |
| T11 | S | A | Docs: `docs/architecture/mobile.md`, `working-notes.md`, `AGENTS.md` pointer, `docs/README.md` | T10 | those docs | G-ROOT | — |
| T12-open | S | A | Push, G-BUILD, open PR-1 (house description); merge-safe alone | T11 | — | review lane R1 starts | — |

## M2 backend: `feat/mobile-m2-backend` from M1 head → PR-2 → `main`

| id | lane | tier | title | depends_on | files | acceptance | skill |
|---|---|---|---|---|---|---|---|
| T13 | B | A | Root deps `@better-auth/expo`/`@better-auth/core` 1.7.7 (lockfile, alone); auth: `expo()`, `trustedOrigins`, Apple (env-gated, idToken), account linking, env, `.env.example`, `docs/setup/railway.md`, `auth-config.test.ts` | T01 | `package.json`, `pnpm-lock.yaml`, `src/lib/auth.ts`, `src/lib/env.ts`, `.env.example`, `docs/setup/railway.md`, `agent/tests/auth-config.test.ts` | G-ROOT; G-AGENT; `pnpm ls --depth 0` no `expo-*`; curl `POST /api/auth/sign-in/social` + `expo-origin: storelah://` → `{url}` on 5499, free port | N, SEC |
| T14 | B | A | `GET /api/me`; `user.deleteUser` + `beforeDelete`; `account-delete.ts`; `s3.deleteObjectsByPrefix`; tests | T13,T03 | `src/app/api/me/route.ts`, `src/lib/account-delete.ts`, `src/lib/storage/s3.ts`, `src/lib/auth.ts`, `agent/tests/account-delete.test.ts` | G-ROOT; G-AGENT; G-ISOLATION; `me` → `admitted:false` without `prereleaseAt` | N, SEC |
| T15 | B | A | `GET /api/apps`, `GET /api/apps/[slug]`, `GET /api/apps/[slug]/spec` + lib functions | T13,T08a | `src/app/api/apps/route.ts`, `src/app/api/apps/[slug]/route.ts`, `src/app/api/apps/[slug]/spec/route.ts`, `src/lib/apps.ts` | G-ROOT; G-AGENT (shapes validate; theme tokens equal `themeVars`) | N, SEC |
| T16 | B | A | `src/lib/component-data.ts`, batch + single data routes, `timeCard` | T15 | `src/lib/component-data.ts`, `src/app/api/apps/[slug]/data/route.ts`, `src/app/api/components/[id]/data/route.ts` | G-ROOT; G-AGENT (every seeded type equals `view.load`; Problem strings; `form` null) | N, SEC |
| T17 | B | A | Summary, conversations, templates `detail`/`warnings`, captures `now`, usage kinds + `x-client` whitelist | T13 | `src/app/api/collections/[id]/summary/route.ts`, `src/app/api/conversations/**`, `src/app/api/templates/**`, `src/app/api/captures/route.ts`, `src/app/api/capture/route.ts:63`, `src/lib/usage/latency.ts`, `src/admin-panel/costs/costs-format.ts` | G-ROOT; G-AGENT; no import changes under `src/app/(app)` | N, SEC |
| T17b | B | A | Privacy policy page + landing link | T01 | `src/app/(marketing)/privacy/page.tsx`, landing footer | G-ROOT; page renders; wording flagged in PR body | N |
| T18 | B | A | `ids` and `action` checks via shared schemas; fixture tests | T10,T15 | `src/app/api/apps/[slug]/components/order/route.ts`, `src/app/api/captures/[id]/route.ts`, `agent/tests/route-contracts.test.ts` | G-ROOT; G-AGENT | N |
| T19 | B | A | `mobile-routes.test.ts`, `scripts/smoke-mobile.ts`, `scripts/dev-session.ts`, `smoke:mobile`, contract table in `docs/architecture/mobile.md` | T14,T15,T16,T17,T17b,T18 | those files, `package.json` scripts | G-ROOT; G-AGENT; smoke green against `next dev` | N |
| T14b | B | B | `aiConsentAt` migration (deliberate `db:generate`), `POST /api/me/consent` | T14 | `src/lib/auth.ts`, `src/lib/db/schema.ts`, `drizzle/*`, `src/app/api/me/consent/route.ts` | G-ROOT; G-AGENT; applies in `upgrade-path` | N, SEC |
| T13b | B | B | Reviewer login (env-gated) + `scripts/reviewer-ensure.ts` + `scripts/apple-secret.ts` (Apple client-secret JWT) + runbook note | T13 | `src/lib/auth.ts`, `src/lib/env.ts`, `scripts/reviewer-ensure.ts`, `scripts/apple-secret.ts`, `docs/setup/railway.md` | G-ROOT; G-AGENT | N, SEC |
| T19-open | B | A | Merge M1 head, push, G-BUILD, open PR-2 | T19 | — | review lane R2 | — |

## M3 mobile foundation: `feat/mobile-m3-foundation` from M1 head → PR-3 → `main`

| id | lane | tier | title | depends_on | files | acceptance | skill |
|---|---|---|---|---|---|---|---|
| T20a | Ma | A | **done in #30** Expo scaffold with full §3 dep set, `app.config.ts`, `eas.json`, metro (default), babel, tsconfig, polyfills, `_layout`, `index`, `+not-found`; lockfile (alone) | T01 | `apps/mobile/{package.json,app.config.ts,eas.json,metro.config.js,babel.config.js,tsconfig.json,index.ts,src/polyfills.ts,app/_layout.tsx,app/index.tsx,app/+not-found.tsx}`, `pnpm-lock.yaml` | `tsc`; both exports produce `_expo/static/js`; `expo install --check` | V |
| T20b | Ma | A | **narrowed by #30** (lint config, jest config, `gates.sh`, expo-doctor advisory, `mobile.yml`, `.env.example`, README and the iOS 27 scene plugin are in #30): native-module jest mocks (§3 list in `03-ARCHITECTURE.md`), Geist fonts (`fetch-fonts.mjs`, `expo-font` plugin, runtime `useFonts` fallback), `sync-app-icons.mjs` | T20a | `apps/mobile/{__mocks__/*,jest.setup.ts,scripts/{fetch-fonts,sync-app-icons}.mjs,assets/{fonts,app-icons}/*,app.config.ts,app/_layout.tsx}` | G-MOBILE; G-PREBUILD; a jest test imports each mocked module; every `public/app-icons/*.webp` copied | V, R |
| T21 | Mb | A | Design system: tokens binding, Text, primitives, motion, haptics, Icon map, Skeleton | T20a,T08a | `apps/mobile/src/ui/*` | G-MOBILE; roles on every pressable; no hex outside tokens | V, A, D |
| T22 | Ma | A | Auth client, `apiFetch`, session gate, sign-in, invite (+waitlist), consent | T21,T10 | `apps/mobile/src/lib/{api/client.ts,auth/*,consent.ts,kv.ts}`, `apps/mobile/app/(auth)/*` | G-MOBILE; error-map tests; export bundles better-auth | V, D, SEC |
| T23 | Mb | A | Tab shell, FloatingTabBar with static orb, headers, kv, heartbeat, onboarding | T22 | `apps/mobile/app/(tabs)/_layout.tsx`, `src/features/{shell,onboarding}/*`, `src/lib/activity.ts` | G-MOBILE; snapshots; opaque under Reduce Transparency | V, A, D |
| T24a | Ma | A | Query hooks: me, apps, bundle, overview/component data, captures; SSE + stream helpers | T22,T06 | `apps/mobile/src/lib/api/{queries/*,sse.ts,stream.ts}` | G-MOBILE; fetch-mock tests | V, R |
| T24b | Mb | B | Hooks: rows, summary, records, templates, conversations, models | T24a | `apps/mobile/src/lib/api/queries/*` | G-MOBILE | V |
| T25 | Ma | A | Apps grid (read), AppCard, AppIcon, starters, "+" | T23,T24a | `apps/mobile/app/(tabs)/apps/index.tsx`, `src/features/apps/*`, `assets/app-icons/*` | G-MOBILE; 3 apps and 0 apps; icons resolve for every `APP_ICON_KEYS` | V, R, D |
| T26 | Mb | A | Logs feed (shared `groupByDay`, server `now`) + Chats | T23,T24a | `apps/mobile/app/(tabs)/logs/index.tsx`, `app/chats/index.tsx`, `src/features/logs/*`, `src/store/logs-visit.ts` | G-MOBILE; grouping; paging; unread; deep link | V, R, D |
| T22b | Mb | B | Sign in with Apple button (`expo-apple-authentication`, iOS only, nonce, hidden unless `EXPO_PUBLIC_APPLE_SIGNIN`), Hide My Email note | T22 | `apps/mobile/app/(auth)/sign-in.tsx`, `apps/mobile/src/lib/auth/apple.ts` | G-MOBILE; hidden when off; `signIn.social({provider:"apple", idToken:{token, nonce}})` mocked | V, D, SEC |
| T27 | Mb | A | Settings: usage, your templates, admin link, sign out (outbox warning), delete account with re-auth | T22 | `apps/mobile/app/settings/*`, `src/features/profile/*` | G-MOBILE | V, D, SEC |
| T28-open | Ma | A | Merge M2 head, push, open PR-3 | T25,T26,T27 | — | review lane R3 | — |

## M4 app page: `feat/mobile-m4-app-page` from M3 head → PR-4 → `main`

| id | lane | tier | title | depends_on | files | acceptance | skill |
|---|---|---|---|---|---|---|---|
| T29 | Ma | A | App page frame: header, theme, switcher, bundle query, Recordings, `useDockTarget` on focus | T25,T24a | `apps/mobile/app/(tabs)/apps/[slug].tsx`, `src/features/app/*`, `src/store/dock-target.ts` | G-MOBILE; `PATCH {color}`; dock target = open app | V, A, D |
| T30a | Mb | A | Renderer core, Bento, ColorCard, Meters, Fit, Skeleton, Problem, overview batch query, 15 typed stubs | T29,T08b | `apps/mobile/src/renderer/*` | G-MOBILE; bento parity; exhaustive map | V, R |
| T30b | Ma | A | summary_card, streak, leaderboard, upcoming, goal, filter_chips via `shared/render` | T30a,T08c | `apps/mobile/src/renderer/views/{summary_card,streak,leaderboard,upcoming,goal,filter_chips}.tsx` | G-MOBILE; same-function tests | V, D |
| T33 | Mb | A | table, form, FieldInput, My data, delete/undo, pending rows; `lib/validate.ts` binds TypeBox | T30a,T05b | `apps/mobile/src/renderer/views/{table,form}.tsx`, `src/features/app/DataTables.tsx`, `src/lib/validate.ts` | G-MOBILE; inline errors; blanks dropped; `defaultNow` filled | V, R, D |
| T31 | Ma | B | chart, funnel, burndown (victory-native/Skia) | T30a | `apps/mobile/src/renderer/{views/{chart,funnel,burndown}.tsx,charts/*}` | G-MOBILE; series colours = `seriesColors()`; text summary | V, R, D |
| T32 | Mb | B | calendar, heatmap, kanban | T30a | `apps/mobile/src/renderer/views/{calendar,heatmap,kanban}.tsx` | G-MOBILE; `heatLevel` parity; kanban snaps | V, D |
| T34 | Ma | B | custom blocks via shared interpreter, view icons, DesignViewBox, ViewPreview | T31,T07 | `apps/mobile/src/renderer/{views/custom.tsx,view-icons.ts}`, `app/apps/[slug]/design.tsx` | G-MOBILE; every block kind; unknown kind → Problem | V, D |
| T35 | Mb | B | Structure, publish, delete app, identity editor | T33 | `apps/mobile/src/features/structure/*`, `app/apps/[slug]/identity.tsx` | G-MOBILE | V, D |
| T36 | Ma | B | Edit mode, SortableBento, ComponentMenu, BackHandler | T30a,T25 | `apps/mobile/src/features/apps/EditMode*`, `src/renderer/SortableBento.tsx` | G-MOBILE | V, A, D |
| T37-open | — | A | Push, open PR-4 | T30b,T33 (+ done Tier B) | — | review lane R4 | — |

## M5 capture: `feat/mobile-m5-capture` from M4 head → PR-5 → `main`

| id | lane | tier | title | depends_on | files | acceptance | skill |
|---|---|---|---|---|---|---|---|
| T38 | Ma | A | iOS recorder (expo-audio WAV), metering, audio mode, interruptions, AppState; Android stub hidden; `capture-upload.test.ts` FLLR fixture | T29 | `apps/mobile/src/features/capture/recorder*.ts`, `agent/tests/capture-upload.test.ts` | G-MOBILE; G-AGENT; options snapshot; audio mode reset | V, R |
| T39 | Mb | A | sqlite outbox store (`userId`), queue adapter over `queue-core`, `uploadAsync` MULTIPART, follow, `expo-network` resume, invalidation, wipe on sign-out/delete | T24a,T06b | `apps/mobile/src/features/capture/{outbox-store,queue,transport,follow}.ts` | G-MOBILE; ported tests; `x-capture-key` always; per-user rows | V, R, SEC |
| T40a | Ma | A | Dock state machine, text capture, job cards, warm ping, `appId` scoping, Android back | T39 | `apps/mobile/src/features/capture/{Dock,JobCardStack,TextCapture}.tsx`, `src/store/dock.ts` | G-MOBILE; reducer tests | V, A, D |
| T40b | Mb | A | Voice recording path, Skia GlassOrb, waveform, veil, haptics (fly-to-tile Tier B) | T40a,T38 | `apps/mobile/src/features/capture/{GlassOrb,Waveform,Veil}.tsx`, `apps/mobile/MOTION.md` | G-MOBILE; `MOTION.md` entries | A, V, D |
| T41a | Ma | A | Held sheet: HeldConfirm, EntryFields, Distribution, CaptureResult | T39,T33 | `apps/mobile/app/held/[id].tsx`, `src/features/capture/held/*` | G-MOBILE; bodies match contract; auto-open on `needs_confirmation` | V, D |
| T41b | Mb | A | Capture detail sheet, MiniPlayer, icon legend (legend removed in UX2: one status mark per row needs none) | T26,T39 | `apps/mobile/app/capture/[id].tsx`, `src/features/logs/{Detail,MiniPlayer}.tsx` | G-MOBILE; Cookie header on player | V, D |
| T38b | Ma | B | Android PCM recorder (`@siteed/expo-audio-studio`), WAV fixture through `checkAudio()`, un-hide mic | T38 | `apps/mobile/src/features/capture/recorder.android.ts`, `agent/tests/fixtures/android.wav` | G-MOBILE; G-AGENT | V, R |
| T42-open | — | A | Push, open PR-5 | T40b,T41a,T41b | — | review lane R5 | — |

## M6 build, templates, voice, polish: `feat/mobile-m6-build-voice` from M5 head → PR-6 → `main`

| id | lane | tier | title | depends_on | files | acceptance | skill |
|---|---|---|---|---|---|---|---|
| T43 | Ma | B | Templates gallery, detail, actions | T34,T24b | `apps/mobile/app/templates/*`, `src/features/templates/*` | G-MOBILE; thumbs from shared preview-data | V, R, D |
| T44 | Mb | B | Build pick grid, preview sheet, adopt, prompt, model picker | T43 | `apps/mobile/app/build/*`, `src/features/build/{Pick,Preview,Prompt,ModelPicker}.tsx`, `src/store/build-model.ts` | G-MOBILE; adopt navigates; tab bar hidden | V, A, D |
| T45a | Ma | B | Build chat transport (`useChat` over `expo/fetch`), fixture replay, 409/429/400, reopen | T44 | `apps/mobile/src/features/build/{chat,transport}.ts*`, `scripts/record-build-stream.ts` or fixture | G-MOBILE; every part renders | V, R |
| T45b | Mb | B | Tool parts: StructurePreview, QuestionCard, AppReady (`/api/apps/[slug]/spec`), design view | T45a | `apps/mobile/src/features/build/parts/*` | G-MOBILE; `addToolOutput` auto-sends | V, D |
| T46 | Ma | B | Voice (lazy LiveKit, `registerGlobals()` in loader), held voice settle, echo guard, voice picker, background audio, Android FGS, Expo Go detection; voice reducer half → shared | T41a,T09 | `apps/mobile/app/voice/index.tsx`, `src/features/voice/*`, `packages/shared/src/voice/*` | G-MOBILE; G-PREBUILD; mocked `Room` | V, R |
| T47 | Mb | B | Motion and haptics pass, `MOTION.md` | T40b | `apps/mobile/**` (motion only), `MOTION.md` | G-MOBILE | A |
| T48 | — | B | A11y pass + independent apple-design and rnbp review | T47 | `apps/mobile/**` | G-MOBILE; review findings resolved | D, R, I |
| T49 | — | B | Maestro flows, README runbook, `eas.json` schema check, query persister, iOS submission checklist | T41b,T45b | `apps/mobile/{maestro/flows/*,README.md,src/lib/api/persister.ts}` | G-MOBILE | V |
| T50-open | — | B | Push, open PR-6 (the Finalize step writes the report) | T43,T44,T45a,T45b,T46,T47,T48,T49 (those done) | — | report posted | — |

**Tier A critical path** (T01, T20a done in #30): T03 → T08a/T04 → T05a → T06 → T10 → (T20b → T21 → T22 → T23 → T24a → T25 → T29 → T30a → T30b → T33), with T06b → T39 → T40a → T40b → T41a. Backend lane runs beside it.

**Parking order (last to first):** T49, T48, T47, T46, T45b, T45a, T44, T43, T38b, T36, T35, T34, T32, T31, T24b, T22b, T13b, T14b, T09, T07, T08b.

---

## Orchestration

The loop that consumes this file is [`orchestrate-mobile-build.workflow.js`](./orchestrate-mobile-build.workflow.js). Its
preflight, roles, per-task and per-milestone cycles, review lanes, `progress.json` state, stop conditions, invariants and
final report are specified in [`05-ORCHESTRATION.md`](./05-ORCHESTRATION.md). This file holds only the task graph; where the
two disagree, 05 wins.
