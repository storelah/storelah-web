# 02 · Feature parity matrix

P0 = Tier A overnight. P1 = Tier B tonight if time allows. P2 = follow-up. **[sim]** = verified by Maestro only. Acceptance runs without a simulator unless marked [sim]. Web sources from `src/app/(app)` and `src/components`.

## Auth and shell

| Web feature (source) | Native | P | Acceptance |
|---|---|---|---|
| Google sign-in (`landing/LandingAccount.tsx:39`) | `(auth)/sign-in` | P0 | `apiFetch` sends Cookie, `credentials:"omit"`, `x-client`; 401 clears SecureStore; curl `POST /api/auth/sign-in/social` with `expo-origin: storelah://` returns `{url}` against test DB |
| Pre-release code (`landing/HoldUnlock.tsx:166-175`) | `(auth)/invite` + waitlist | P0 | 400/429 messages verbatim (`prerelease/pass/route.ts:30-39`); success refetches `/api/me`; screen reads "Invite code" |
| AI consent (new) | the phone has no consent screen: Sign in's footnote "By continuing, you agree to the Privacy Policy." is the consent, and Continue records it (`apps/mobile/src/lib/consent.ts`); the web asks on its own screen (`ConsentGate` in the `(app)` layout) | P0 kv / P1 server | nothing is captured until the person has agreed, on the phone by pressing Continue and on the web by the gate; agreeing on either is stored on the account (`aiConsentAt`), so the other does not ask; the web's words are in `packages/shared/src/ai/consent.ts`; copy names each outside AI service by its kind and job (speech to text, filling in entries, routing), no vendor; the vendors are in `docs/agents/working-notes.md` |
| Privacy policy (new) | link on sign-in and Settings | P0 | opens `/privacy` |
| Sign in with Apple (new) | native button behind `EXPO_PUBLIC_APPLE_SIGNIN` | P1 | hidden when off; iOS only; nonce passed |
| Shell, header, tab bar (`TabBar.tsx:42-89`, `PhoneHeader.tsx`) | FloatingTabBar Apps · GlassOrb · Notifications; Settings = gear on Notifications; Build = "+" on Apps | P0 | three labelled targets; orb ≥44 pt; no tab animation; bar hidden while chatting |
| Heartbeat (`ActivityHeartbeat.tsx:13-27`) | `lib/activity.ts` | P1 | fake timers: `POST /api/activity` every 60 s, flushed on background |
| Onboarding (`auth/Onboarding.tsx:8-39`) | 4 steps + consent, kv `storelah:onboarded` | P1 | shown once; skippable |

## Apps

| Web feature | Native | P | Acceptance |
|---|---|---|---|
| Apps grid, AppCard, AppIcon, starters, "+" (`apps/page.tsx:15-67`, `AppCard.tsx:18-165`, `BuildAppButton.tsx:15-45`) | `(tabs)/apps/index` | P0 | n cards with 4 cols × 6 rows tinted by palette; 0 apps → starters; "Build app +" folds after 1.6 s |
| Grid edit mode (`AppsGrid.tsx:41-418`) | `features/apps/EditMode` | P1 | reducer tests; optimistic delete rollback; Android back exits; [sim] |
| Identity editor (`AppIdentityEditor.tsx:18-105`) | `apps/[slug]/identity` formSheet | P1 | `PATCH {name, icon}` |
| App header, palette, view switcher (`AppHeader.tsx`, `AppView.tsx`) | `features/app/*` | P0 | `PATCH {color}`; `structure` labelled "Settings" (`src/lib/views.ts:10-18`) |
| Per-app theme (`src/lib/themes.ts`) | `useAppTheme` from bundle | P0 | components themed; canvas white |
| Overview renderer + bento (`Renderer.tsx:64-140`, `bento.ts`) | `renderer/*` over batch endpoint | P0 | `bentoPlan` parity; per-card skeleton and Problem; "Nothing to show in this view." |
| 15 renderers (`renderer/views/index.ts:25-51`) | `renderer/views/*` | P0: summary_card, streak, leaderboard, upcoming, goal, filter_chips, table, form. P1: chart, funnel, burndown, calendar, heatmap, kanban, custom | exhaustive map typechecks; fixtures from shared `sample.ts`; pure logic imported from `shared/render` |
| Filter chips (`FilterChips.tsx:28-132`) | route param `f` | P0 | `pageFilterParams` round-trip |
| Reorder, delete component (`SortableBento.tsx`, `ComponentMenu.tsx`) | long-press | P1 | `PUT order` body matches contract |
| Design view + ViewPreview (`DesignViewBox.tsx`, `ViewPreview.tsx`) | `apps/[slug]/design` | P1 | round-trip mocked; AI disclosure line |
| My data, delete/undo, add entry (`DataTables.tsx`, `TableComponent.tsx`, `FormComponent.tsx`) | `DataTables`, `views/table`, `form` | P0 | `summary` drives total + pending; undo via `batchId`; shared `validateRecord` (coercing) before `POST /api/records` |
| Recordings (`notifications/NotificationsFeed.tsx` with `appId`) | Notifications rows with `app=` | P0 | mocked page |
| Structure, publish, delete app (`SchemaEditor.tsx`, `PublishTemplateSection.tsx`, `DeleteAppSection.tsx`) | `features/structure/*` | P1 | `planFieldRemoval` dependents; typed name |

## Capture

| Web feature | Native | P | Acceptance |
|---|---|---|---|
| CaptureDock voice (`CaptureDock.tsx:57-761`, `recorder.ts`) | `features/capture/*` iOS | P0 | recorder options snapshot (LINEARPCM, 16000, 1 ch, 16-bit, LE, not float, metering); mic opens on tap only; warm ping at start + every 3 s; `appId` from `useDockTarget` = open app; background/interruption ≥300 ms → send, else discard; 300 ms double-tap guard; 120 s auto-send; Android back cancels; [sim] |
| Text capture "Aa" | same | P0 | JSON `{text, appId?, key}` ≤2000; [sim] |
| Android voice | `recorder.android.ts` via `@siteed/expo-audio-studio` 3.2.2 | P1 gated | WAV header passes `checkAudio()` (`upload.ts:131`); until then mic hidden on Android, "type instead" |
| Outbox + queue (`outbox-core.ts`, `capture-queue.ts`) | shared `queue-core` + sqlite store | P0 | ported tests; rows carry `userId`, only current user's rows send; sign-out warns and wipes; delete wipes outbox, files, kv, query cache; 401/403 kept; 429 honours Retry-After; resume on launch, AppState active, `expo-network` reconnect; [sim] offline |
| Follow SSE → poll (`capture-queue.ts:101-131,315-389`) | `follow.ts` + shared `sse.ts` | P0 | parser handles `retry:`, heartbeats, multi-line data, split chunks; 3 s silence → `pollDelay`; paused in background |
| Job cards, stage words, fly (`CaptureDock.tsx:624`, `capture-stage.ts`) | `JobCardStack` | P0 (fly P1) | words from `stepLabel`; failure stays 8 s |
| Held capture (`HeldCaptureDrawer.tsx`, `HeldConfirm.tsx`) | `held/[id]` formSheet | P0 | ranked places, "Another app…", editable entries, missing-detail variant, Discard; bodies match contract; auto-open on `needs_confirmation` |
| Held voice settle (`HeldCaptureDrawer.tsx:136-186`) | same sheet, dev build | P1 | hidden in Expo Go; mocked `Room` |

## Notifications, chats, settings

| Web feature | Native | P | Acceptance |
|---|---|---|---|
| Notifications feed (`notifications/NotificationsFeed.tsx`, `notifications/days.ts`; was the Logs feed) | `(tabs)/notifications/index` | P0 | shared `groupByDay(items, at)` + `dayLabel(key, now)` with server `now`; rows named for their app (or "Unsaved") with one status from the shared `notificationOf`; unread dot; paging; pull to refresh; `storelah://notifications?entry=` (`storelah://logs?entry=` redirects) |
| Notifications detail + MiniPlayer (`NotificationsFeed.tsx`, `MiniPlayer.tsx`) | `capture/[id]` formSheet | P0 | player sends Cookie header |
| Chats (`chats/page.tsx:17-59`) | `chats/index` | P0 | opens `build?c=` |
| Settings (`profile/page.tsx:23-88`, `UsageQuotas.tsx`) | `settings/index` | P0 | usage bars from `/api/me`; "Your templates"; Admin row (`Linking.openURL`) for admins (`profile/page.tsx:29`); sign out |
| Delete account (new) | `settings/delete-account` → `authClient.deleteUser()` | P0 | typed "DELETE"; warns published templates are removed; re-auth path on stale session |

## Templates, build, voice

| Web feature | Native | P | Acceptance |
|---|---|---|---|
| Templates gallery, detail, actions (`templates/**`, `TemplateActions.tsx:17-136`) | `templates/*` | P1 | thumbs from shared preview-data (`detail=1`) |
| Build pick, preview, adopt, prompt, model picker (`BuildPrompt.tsx`, `TemplatePreviewSheet.tsx`, `ModelPicker.tsx`) | `build/*` | P1 | adopt navigates; tab bar hidden |
| Build chat (`BuildChat.tsx`) | `useChat` over `expo/fetch` | P1 | fixture replay renders every part; `addToolOutput` auto-sends; 409/429/400; reopen via `/api/conversations/[id]` |
| Voice session (`VoiceSession.tsx`, `useVoiceRoom.ts`) | `voice/index` (dev build) | P1 | mocked `Room`; echo guard default on (`browser-speech.ts:22`); EN/MS voice picker; `UIBackgroundModes:["audio"]` + Android `FOREGROUND_SERVICE_MICROPHONE` for sessions only |

## Not built / later

| Item | Status |
|---|---|
| Docs (`/docs`), admin, simulation, Payload | not built (web-only) |
| Dark mode, push, widgets, Background Sync (`expo-background-task`) | P2 |
