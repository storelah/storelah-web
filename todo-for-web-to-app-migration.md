# To do for the web to app migration

Plan for bringing Storelah to iOS and Android with React Native (Expo), keeping the current Next.js app as the
backend and the web version. Written 2026-10-07 from the code as it stands; check each item against the code
before acting on it.

## Decisions so far

- **Generated UI is JSON only.** The model picks prebuilt components (registry: form, table, chart, summary card,
  calendar) and custom blocks (`src/lib/registry/custom.ts`) and fills their config. It never writes code.
  Coded views (the old `code` component run in a sandboxed iframe) are removed from the code base.
- **One description, two renderers.** The same component JSON is drawn by the web renderer and by a native one.
  The generation side (prompts, query vocabulary, validation, RLS) does not change.
- **Start as a native shell, grow into native screens.** Expo app with native navigation and capture, web screens
  in a WebView where native is not worth it yet.

## What stays and what changes

| Area | Size | Fate |
| --- | --- | --- |
| `agent/` (voice worker) | ~10.8k lines | Keep as is |
| `src/lib` (db, AI, Jev, registry, validation, records, storage) | ~10.9k lines | Keep ~90%. Browser-only files get native versions: `audio/recorder.ts`, `audio/outbox.ts`, `browser-storage.ts`, `auth-client.ts` |
| `src/app/api` (27 route handlers) | ~0.9k lines | Keep, plus new endpoints (below) |
| `src/components` + pages | ~15k lines | Web stays. Native screens are rewritten one at a time |

Web-only libraries with no native drop-in: `echarts`, `ogl` (WebGL), `motion`, `@base-ui-components/react`,
`@dnd-kit/*`. Native counterparts to pick: Victory Native or Skia charts, Skia for effects, Reanimated,
Gesture Handler, a native icon set.

## Phase 0: retire coded views

- [x] Stop offering the "code" component to the model.
- [x] Coded views already stored: their rows stay in the database but are skipped on read (`getAppBundle`), so
      they no longer show. Redesign them as block views if anyone misses one.
- [ ] Track which requests the blocks cannot express, and turn repeated ones into new block types.
- [ ] Add layout blocks (row, column, grid, tabs) with `id` + `parent` references, since the model's structured
      output does not accept recursive schemas.
- [x] Delete `src/view-runtime`, `src/lib/view-frame.ts`, `scripts/build-view-runtime.ts` and the
      `view-runtime` step in `dev` / `build`.

## Phase 1: Expo shell with a WebView

- [ ] New Expo app (separate package in the pnpm workspace) loading the production site in `react-native-webview`.
- [ ] Microphone in the WebView: `NSMicrophoneUsageDescription` and `mediaCapturePermissionGrantType` on iOS,
      `RECORD_AUDIO` and `onPermissionRequest` on Android.
- [ ] Offline outbox: service workers in an iOS WebView need App-Bound Domains (`limitsNavigationsToAppBoundDomains`).
      Test early; without it, the IndexedDB outbox works but background retry does not.
- [ ] Login keeps working with cookies inside the WebView.
- [ ] Add native touches so App Review does not reject a plain wrapper (guideline 4.2): haptics on hold-to-talk,
      push notifications, a share extension or capture shortcut.

## Phase 2: native capture (first native screen)

- [ ] Record with `expo-audio`; keep the microphone warm like `recorder.ts` does today.
- [ ] Audio format: the capture route takes WAV or MP3. iOS can record PCM WAV; Android's recorder cannot. Either
      record raw PCM with a streaming library, or let `/api/capture` accept m4a and convert on the server.
- [ ] Native outbox (SQLite or MMKV) with the same idempotency key as `outbox-core.ts`, so retries are not filed twice.
- [ ] Background audio mode so recording survives the screen locking; handle interruptions (calls, Siri).
- [ ] Ways in from outside the app: App Intent (Siri, Shortcuts, the Action button), a widget, an Android
      quick-settings tile.
- [ ] Native bridge so the WebView pages can open the native capture sheet.

## Phase 3: native shell and main screens

- [ ] Navigation and tab bar with `expo-router` (native tabs on iOS).
- [ ] Apps grid, Logs, Settings native.
- [ ] Native renderer for the 5 registry components and every custom block type.
- [ ] Theme tokens from `src/app/globals.css` and `src/lib/themes.ts` moved into a shared JS object both apps read.
- [ ] Dark mode, Dynamic Type, safe areas, long-press menus, bottom sheets.
- [ ] Leave the Build chat, structure editor, docs and admin in the WebView until there is a reason to move them.

## Backend work the native app needs

- [ ] Token login for native: better-auth's Expo plugin, sessions in secure storage.
- [ ] JSON endpoints for data that pages now read inside server components (apps list, an app's components and
      their data, logs). Each component already fetches only what it draws (`src/lib/records.ts`), so these are
      thin wrappers.
- [ ] Shared package for what both apps import: registry schemas (TypeBox), `validateRecord()`, types, theme tokens.
- [ ] Push notifications: a table of device push tokens per user, a sender (Expo push service, or APNs and FCM
      directly), and the events that trigger them (entry needs confirming, reminders, weekly summary).
- [ ] Ask for notification permission at a useful moment (after the first entry), not at launch: iOS shows the
      prompt only once.

## Reading other apps' notifications

- **iOS: not possible.** Apps cannot read other apps' notifications. iOS 26.3's Notification Forwarding is EU only,
  for third-party accessories such as smartwatches, set up by the user in Settings, and its data may not be used
  for anything else.
- **Android: possible, set by hand.** `NotificationListenerService` needs the user to turn it on in Settings >
  Notification access (the app can open that screen). Expect Google Play to review the app closely for this.
- **iOS alternatives for logging spending automatically:** an App Intent that Shortcuts automations can call
  (including the Wallet "Transaction" trigger), a share extension, an address for forwarded bank alert emails.

## Before submitting to the stores

- [ ] Apple and Google developer accounts, bundle id, app icons from the logo brief.
- [ ] Privacy labels: microphone, audio stored on our servers, AI processing by third parties (Qwen, Microsoft
      transcription through OpenRouter, Jev).
- [ ] Account deletion inside the app (required by Apple when sign-up is in the app).
- [ ] A privacy-focused login option, such as Sign in with Apple, if Google sign-in is offered on iOS
      (Apple guideline 4.8).
- [ ] EAS Build and EAS Update for builds and over-the-air JS updates.
