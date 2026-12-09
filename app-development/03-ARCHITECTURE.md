# 03 · Architecture

## Stack (pinned)

Expo SDK 57 (`expo` 57.0.x, exact pin in `apps/mobile/package.json`; SDK 58 is only on `next`). #30 (T20a) installed the whole set with `npx expo install` inside `apps/mobile`. Feature tasks leave the lockfile alone; an Expo patch bump (e.g. 57.0.29 → 57.0.30) is allowed in any task as its own commit, made with `npx expo install --fix` inside `apps/mobile`. `npx expo install --check` runs in G-MOBILE as an advisory WARNING, never a failure. Pins come from the installed `expo`'s `bundledNativeModules.json`, not npm latest.

| Concern | Package | Version / note |
|---|---|---|
| Core | `expo` / `react-native` / `react` | 57.0.x / 0.86.3 / 19.2.3 (web is 19.2.8; React stays out of shared; never override globally) |
| Routing | `expo-router`, `react-native-screens`, `react-native-safe-area-context` | ~57.0.26, ~4.26.0, ~5.7.0 |
| Motion | `react-native-reanimated`, `react-native-worklets`, `react-native-gesture-handler` | 4.5.1, 0.10.1, ~2.32.0 (v2 builder API) |
| Keyboard | `react-native-keyboard-controller` | 1.21.9 |
| Lists | `@shopify/flash-list` | 2.0.2 (no `estimatedItemSize`) |
| Images, icons | `expo-image` ~57.0.5, `expo-symbols` ~57.0.3, `@hugeicons/react-native` 1.0.16 + `@hugeicons/core-free-icons` (web major), `react-native-svg` 15.15.4 | |
| Feedback | `expo-haptics`, `expo-blur` | ~57.0.x |
| Audio | `expo-audio` ~57.0.5; Android PCM (gated) `@siteed/expo-audio-studio` 3.2.2 | |
| Voice | `@livekit/react-native` 3.0.0, `@livekit/react-native-webrtc` 144.2.0, `@livekit/react-native-expo-plugin` 1.0.3, `livekit-client` 2.22.4 | lazy; dev build only; `@config-plugins/react-native-webrtc` only if G-PREBUILD proves it needed |
| Auth | `better-auth` 1.7.7, `@better-auth/expo` 1.7.7, `expo-secure-store`, `expo-web-browser`, `expo-linking`, `expo-constants`, `expo-network` ~57.0.2, `expo-apple-authentication` ~57.0.2 | exact match with installed server `better-auth` 1.7.7 (`package.json:76`, range `^1.7.7`) |
| Build chat | `ai` ^7.0.127, `@ai-sdk/react` ^4.0.130 (root ranges); polyfills `@ungap/structured-clone`, `@stardazed/streams-text-encoding` | |
| State | `@tanstack/react-query` 5.104.2, `zustand` 5.0.15 | |
| Storage | `expo-sqlite` ~57.0.4 (+kv-store), `expo-file-system` ~57.0.7 (`/legacy` for `uploadAsync`, verified export), `expo-crypto` | |
| Charts | `victory-native` 42.0.1, `@shopify/react-native-skia` 2.6.2 | |
| Speech | `expo-speech` ~57.0.3 | |
| Fonts | `expo-font` plugin + runtime `useFonts` fallback (Expo Go) | Geist / Geist Mono |
| Background (P2) | `expo-background-task` ~57.0.21 | |
| Dev | `expo-dev-client`, `expo-build-properties`, `eslint-config-expo` ~57.0.2, `jest` ~29.7, `jest-expo` ~57.0.6, `@testing-library/react-native` 13.3.3 (14.x needs `test-renderer`), `typescript` ~6.0.3 (root and shared stay on ^5) | |
| E2E | Maestro 2.11.0 + `openjdk@17` | installed: `~/.maestro/bin/maestro`, `JAVA_HOME=/opt/homebrew/opt/openjdk@17` |

Shared: `@sinclair/typebox ^0.34.52`, `zod ^4.6.5`. Root: `@better-auth/expo@1.7.7`, `@better-auth/core@1.7.7`, `@storelah/shared: workspace:*`.

## Workspace (root edits, T01, as built)

| File | Change | Why |
|---|---|---|
| `pnpm-workspace.yaml` | `packages: [".", "apps/*", "packages/*"]`; `overrides` dropping `drizzle-orm>expo-sqlite` and `next>babel-plugin-macros`; `peerDependencyRules.ignoreMissing: ["expo-*"]`; `@shopify/react-native-skia` added to `onlyBuiltDependencies` | the web app stays at the root; the overrides keep Expo out of the web app's optional peers (shared lockfile) |
| `package.json` | `@storelah/shared: workspace:*`; scripts `gate:web`, `shared:{typecheck,lint,test}`, `mobile:{dev,ios,android,lint,typecheck,test,format,export:ios}` | `@better-auth/expo`/`@better-auth/core` and `smoke:mobile` come with the backend tasks (T13, T19) |
| `tsconfig.json` | `exclude` += `apps/**`, `packages/**`, `.claude/**` | root include globs everything |
| `eslint.config.mjs` | `globalIgnores` += `apps/**`, `packages/**`, `.claude/**` | members lint with their own configs |
| `next.config.ts` | `transpilePackages: ["@storelah/shared"]` | TS source exports |
| `.gitignore` | `/.claude/`, `node_modules/` at any depth, `apps/mobile/{.expo,ios,android,dist,web-build}`, signing files | |
| `railpack.json` | install step = Railpack's generated one plus `--filter storelah` | the web image never installs `apps/mobile` deps |
| `.github/workflows/tests.yml` | each job installs with `--filter storelah` | matches Railpack |
| `.github/workflows/mobile.yml` | path-filtered `apps/mobile/**`, `packages/shared/**`; G-SHARED + G-MOBILE (`apps/mobile/scripts/gates.sh`) | |

`railway.json` unchanged. Root `pnpm ls --depth 0` shows no `expo-*`, and the lockfile's root importer differs from `main` only by the `@storelah/shared` link. A new workspace package needs its `package.json` copy added to `railpack.json`'s install step (it mirrors the generated plan; `railpack plan .` shows it).

## `apps/mobile` layout

```
app.config.ts      scheme "storelah"; bundleIdentifier/package "com.storelah.app"; userInterfaceStyle "light";
                   ios.usesAppleSignIn; infoPlist {CADisableMinimumFrameDurationOnPhone:true, ITSAppUsesNonExemptEncryption:false};
                   ios.privacyManifests; android.blockedPermissions; plugins: expo-router, expo-font, expo-audio (mic string),
                   expo-secure-store, expo-sqlite, expo-apple-authentication, expo-build-properties (android cleartext dev only),
                   @livekit/react-native-expo-plugin, expo-splash-screen, ./plugins/with-scene-lifecycle
plugins/with-scene-lifecycle.js   iOS 27 requires the UIScene life cycle: adds SceneDelegate (ExpoAppSceneDelegate) and
                   the scene manifest at prebuild. Never remove it or move window creation back into AppDelegate;
                   delete it only when Expo's template ships its own SceneDelegate.
eas.json           development (ios.simulator true), preview, production; schema-validated, no login overnight
metro.config.js    getDefaultConfig(__dirname) only; overrides only if `expo export` fails
babel.config.js    babel-preset-expo
jest.config.js     preset jest-expo; moduleNameMapper @storelah/shared/(.*);
                   transformIgnorePatterns node_modules/(?!(\.pnpm|react-native|@react-native|expo|@expo|@storelah|...));
                   mocks: expo-audio, expo-sqlite (memory), expo-secure-store, @livekit/react-native, skia (shipped mock),
                   expo-haptics, expo-apple-authentication, expo-gl (a plain view, no context unless a test hands one),
                   react-native-enriched-html (a TextInput holding the note; both hand-written in `__mocks__/`)
scripts/           gates.sh, fetch-fonts.mjs
.maestro/          Maestro flows (config.yaml orders them; subflows/ shared steps): sign-in, apps-grid, app-views, records,
                   structure, edit-mode, notifications, settings, sign-out; later capture-text, capture-voice, offline-outbox,
                   build-adopt, voice-ready
MOTION.md          every animation: purpose, ingredients, feel-check
app/
  _layout.tsx      GestureHandlerRootView, KeyboardProvider, QueryClientProvider, SessionProvider, useFonts, splash
  index.tsx        redirect by session state
  (auth)/sign-in.tsx, invite.tsx, consent.tsx
  (tabs)/_layout.tsx                     Tabs + FloatingTabBar (animation none)
  (tabs)/apps/index.tsx, (tabs)/apps/[slug].tsx (view=overview|data|recordings|structure), (tabs)/notifications/index.tsx (logs.tsx redirects the old storelah://logs links)
  apps/[slug]/{identity,design}.tsx, capture/[id].tsx, held/[id].tsx          formSheets
  build/index.tsx, build/preview/[slug].tsx, chats/index.tsx, settings/{index,delete-account}.tsx,
  templates/{index,[slug]}.tsx, voice/index.tsx (dev build), dev/session.tsx (EXPO_PUBLIC_E2E=1 && __DEV__), +not-found.tsx
src/
  lib/api/{client,sse,stream,persister}.ts, lib/api/queries/*.ts (keys in one file)
  lib/auth/{client.ts,session.tsx}
  lib/{activity,kv,intl,consent,validate}.ts
  ui/{tokens,motion,haptics}.ts, ui/*.tsx primitives, ui/Icon.tsx
  renderer/{Renderer,Bento,SortableBento,ColorCard,Meters,Fit,Skeleton,Problem}.tsx, renderer/views/<15>.tsx,
  renderer/charts/*, view-icons.ts (Record<CustomIcon,…> over @hugeicons/react-native)
  features/{apps,app,structure,capture,logs,build,templates,voice,profile,onboarding,shell}/*
  store/{dock,dock-target,pending,logs-visit,build-model}.ts   zustand + selectors
__tests__/
```

## Navigation

| Area | Pattern |
|---|---|
| Root | `Stack`; `index` redirects by session state `loading|signedOut|needsCode|needsConsent|ready|readOnly` |
| Tabs | custom `Tabs` + FloatingTabBar: Apps · GlassOrb · Notifications (was Logs); `animation:"none"`; hidden while chatting (documented deviation from NativeTabs: the orb is an action) |
| Per tab | native `Stack`, native headers, `headerLargeTitleEnabled` on lists |
| Sheets | `presentation:"formSheet"`, ≤3 detents, grabber iOS only; identity, design, capture detail, held, build preview |
| Entry points | Build via "+" on Apps; Settings via gear on Notifications; Chats/Templates/Admin from Settings (`TabBar.tsx:11-13`, `notifications/page.tsx`) |
| Deep links | `storelah://notifications?entry=<id>` (`storelah://logs?entry=<id>` still lands there), `storelah://apps/<slug>?view=&f=`, `storelah://build?c=`, `storelah://dev/session?cookie=` (E2E dev only) |
| Android back | cancels live recording, exits edit mode, closes sheets (`BackHandler` in reducers, tested) |

## Data and state

| Layer | Choice |
|---|---|
| Server state | TanStack Query; all keys in `lib/api/queries/keys.ts`; `apiFetch` maps errors (`01-BACKEND-CONTRACT.md`) |
| Overview | one batch query `GET /api/apps/[slug]/data?f=` (per-card error isolation); chip refetch via `GET /api/components/[id]/data` |
| Time | `today`/`now` from server responses only |
| Client state | zustand with selectors: dock, dock-target (open app's id), pending rows, logs-visit (unread), build-model |
| Persistent kv | `expo-sqlite/kv-store`: `storelah:onboarded`, consent flag, last logs visit, build model |
| Secrets | SecureStore via `@better-auth/expo` |
| Validation | `lib/validate.ts` binds shared TypeBox impl (coercing mode for forms); server stays authoritative |
| Persister (Tier B) | query persister on expo-sqlite |

## Offline capture outbox

```
record (expo-audio WAV, Documents/outbox/<key>.wav)  or  text
  → sqlite row {key, userId, kind, appId, audioUri|text, state, attempts, nextAt, lease}
  → queue-core (shared, from capture-queue.ts) with injected {store, transport, follow, emit, clock}
  → transport: uploadAsync MULTIPART (expo-file-system/legacy; BACKGROUND session on iOS) fieldName "audio",
               parameters {key, appId}, headers {Cookie, x-capture-key, x-client}; text → JSON fetch
  → classify(status, json, retry-after) from outbox-core (outbox-core.ts:96-107)
  → follow: expo/fetch SSE + shared sse.ts parser; 3 s silence → poll with pollDelay; paused in background
  → emit → Query invalidation (logs, app data, pending rows)
```

| Rule | Value / source |
|---|---|
| Key | `newKey(n => Crypto.getRandomBytes(n))` (`outbox-core.ts:76-79`) |
| Retry | 1 s doubling to 60 s; 429/503 honour Retry-After (cap 8 days); 401/403 kept until signed in; other 4xx rejected (`outbox-core.ts:82-107`) |
| Expiry | 14 days (`outbox-core.ts:34`) |
| Resume | app launch, AppState active, `expo-network` reconnect |
| Per user | only rows with current `userId` send; sign-out warns and wipes; account delete wipes outbox, files, kv, query cache |
| Dock | 300 ms double-tap guard, 120 s auto-send, warm ping start + every 3 s (`CaptureDock.tsx:23-32`); background/interruption ≥300 ms → send else discard; no background recording mode |
| Audio mode | `setAudioModeAsync({allowsRecording:true, playsInSilentMode:true, interruptionMode:"doNotMix"})` while recording; reset after |
| Recorder (iOS) | `.wav`, 16000 Hz, 1 ch, LINEARPCM 16-bit LE not float, metering on; must pass `checkAudio()` (`src/lib/ingest/upload.ts:131`) |

## Theming

- `packages/shared/src/theme/tokens.ts` is source of truth; test asserts equality with `src/app/tokens.css`.
- `resolveThemeTokens(theme)` → `{accent, accentHover, accentInk, track, trackInk, trackInkHover, data, dataInk}`; web `themeVars` serialises it; `GET /api/apps/[slug]` returns resolved tokens.
- Native binds in `src/ui/tokens.ts`; `useAppTheme()` provides palette tokens to components only (canvas stays white). Colour cards swap to on-colour tokens (`color-card.tsx:30`). Text on colour from `readableOn()`.
- Light-only v1 (`userInterfaceStyle:"light"`), semantic token names so dark mode is additive later.
