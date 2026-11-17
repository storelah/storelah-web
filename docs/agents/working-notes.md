# Working notes for agents

Last updated 2026-10-15.

## Fixed decisions (do not re-litigate)

- Web first, Next.js 16 App Router, TypeScript everywhere. Mobile comes later.
- Single shared Postgres; `tenant_id` on every table; row-level security enforced through the non-superuser role `app_user`.
- Schema as data: user tables are `collections` rows, columns are `fields` rows, entries are `records` rows with a JSONB `data` column. Adding a field is an INSERT. Field keys are permanent, labels are cosmetic.
- Fixed component registry with a JSON Schema and version per component type. The LLM only fills configs.
- AI vendors: Qwen via Alibaba Cloud Model Studio (`DASHSCOPE_API_KEY`) for generation, extraction and the voice agent's speech; capture speech-to-text is xAI `grok-stt-2.0` via OpenRouter (`OPENROUTER_API_KEY`), never Qwen3-ASR; Jev by TypeSafe AI (`TYPESAFE_AI_API_KEY`) for routing and labelling. Storage: S3-compatible, MinIO locally and a Railway Bucket in production. Not Vercel, not Cloudflare R2, not other LLM vendors. See `decisions/`.

## Where things live

| Concern | File |
| --- | --- |
| Tables, RLS policies, field types | `src/lib/db/schema.ts` |
| Pure logic shared with the Expo app (registry, validator seam, format, capture queue, API contracts, theme tokens) | `packages/shared/src/*` (old `src/lib` paths are shims); see `architecture/mobile.md` |
| Tenant-scoped transaction (`withTenant`) | `src/lib/db/client.ts` |
| Tenant resolution (single demo tenant until auth exists) | `src/lib/db/tenant.ts` |
| Component registry + versions + migrateUp | `src/lib/registry/components.ts` |
| Field types, record JSON Schema | `src/lib/registry/fields.ts` |
| Ajv validators (configs, records, LLM output) | `src/lib/registry/validate.ts` |
| Prompt text, by flow and step | `src/prompts/PROMPTS-BUILD-APP/`, `src/prompts/PROMPTS-INGEST-DATA/`, `src/prompts/PROMPTS-SHARED/` |
| Prompt to app (blueprint schema, lint, apply) | `src/lib/ai/blueprint.ts` |
| Capture pipeline (decide, extract, validate, save/hold) | `src/lib/ai/pipeline.ts` |
| Qwen provider + validated JSON loop | `src/lib/ai/qwen.ts` |
| Capture STT (grok-stt-2.0 on OpenRouter) | `src/lib/ai/asr.ts` |
| Jev client (AI SDK evaluate; TypeSafe or Vercel AI Gateway) | `src/lib/ai/jev.ts` |
| LangSmith tracing (two projects) | `src/lib/ai/tracing.ts` |
| S3 / MinIO | `src/lib/storage/s3.ts` |
| Browser recorder (16 kHz WAV) | `src/lib/audio/recorder.ts` |
| Structure reads (apps, collections, fields, components, captures) | `src/lib/apps.ts` |
| Record reads: per-component SQL (aggregates, GROUP BY, keyset pages, calendar month) | `src/lib/records.ts` |
| Adding one entry with known values (the typed form and MCP add_entry) | `src/lib/record-create.ts` |
| Every write to a row of `records`, nothing else writes that table | `src/lib/record-write.ts` |
| MCP layer: OAuth plugins, /connect pages, /mcp route, tools | `src/lib/auth.ts`, `src/app/(marketing)/connect/`, `src/app/mcp/route.ts`, `src/lib/mcp/*`, pure parts in `packages/shared/src/mcp/*`; see `architecture/mcp.md` |
| Add / remove columns, edit a column's context | `src/lib/schema-edit.ts`, impact plan in `src/lib/registry/dependents.ts`, context writer in `src/lib/ai/field-context.ts` |
| Display formatting, app time zone | `src/lib/format.ts` |
| The web's app page: one read-only table, its tab (`?t=`) and its search, filters, period and order (`?q`, `?f`, `?period`, `?sort`), newest added first by default | `src/app/(app)/apps/[slug]/page.tsx`, `src/lib/data-query.ts`, `src/components/app-data/*` |
| Capture dock: record button (tap to start, tap to send), recording veil, thought cards, file-into-app flight | `src/components/CaptureDock.tsx` (flight target: `data-bin-target="<app slug>"`) |
| Notifications (all captures, paged) and audio playback | `captureLog` in `src/lib/apps.ts`, `/notifications` (`/logs` redirects there, `next.config.ts`), `GET /api/captures`, `GET /api/captures/[id]/audio` |
| Colour palettes (component colours only; text chosen by contrast) | `src/lib/themes.ts`; applied in the web's app header (`src/components/app-data/colour.ts`), `AppCards`, `Renderer` |
| Notifications page (the bar's Notifications tab; entries open in a Vaul drawer) | `src/app/(app)/notifications/` (`NotificationsFeed.tsx`, rows in `rows.tsx`); how a row reads (app name or "Unsaved", one status): `notificationOf` in `packages/shared/src/logs/notification.ts`, shared with the Expo app |
| App header: back, Connect Claude, the name and the table tabs, in the app's colour | `src/components/app-data/AppDataHeader.tsx`, `headerPaper` in `src/components/app-data/colour.ts` |
| Settings (the Notifications gear on a phone, the Profile tab from sm up) | `src/app/(app)/profile/page.tsx` (`/profile`) |
| Route handlers | `src/app/api/**` |
| Pages | `src/app/page.tsx`, `src/app/apps/page.tsx`, `src/app/apps/[slug]/page.tsx` |
| Renderer (config rows to React) | `src/components/renderer/*` |
| Design system primitives | `src/components/ui/*`, tokens in `src/app/globals.css` |
| React Bits components (vendored) | `src/components/reactbits/*` |
| Migrations (generated + custom grants) | `drizzle/` |
| Waitlist: Payload collection "Waitlist" (`payload.waitlist`), signup + confirmation email | `src/payload/collections/Waitlist.ts`, `src/lib/waitlist.ts`, `POST /api/waitlist` |
| Transactional email (React Email templates, sent with Resend) | `src/emails/*`; preview with `pnpm email:preview` |
| Scripts: seed, seed-sample, smoke | `scripts/` |

## Conventions

- 2026-10-15: new pure logic (no React, Next, drizzle or `node:*`) goes in `packages/shared/src`, not `src/lib`, so the Expo app gets it too. Import it by subpath (`@storelah/shared/format`), never `@storelah/shared`. When a module moves, its old `src/lib` path stays as an `export *` shim. See `architecture/mobile.md`.
- 2026-10-15: run the shared tests with `pnpm -F @storelah/shared test` (typecheck with `pnpm -F @storelah/shared typecheck`). The Ajv/TypeBox parity test is `agent/tests/validate-parity.test.ts` and runs with `pnpm agent:test`.
- 2026-10-15: `src/lib/db/schema.ts` imports its enums from `@storelah/shared/domain/enums` and drizzle-kit loads them; `pnpm db:generate` writes nothing. The R9 fallback (literal tuples in `schema.ts` plus an equality test) was not needed.
- 2026-10-15: `packages/shared` imports `@sinclair/typebox` without declaring it (it resolves through the root's dependency); declaring it changes the lockfile, which only task T13 may do.
- Every value that reaches the database or the renderer passes an Ajv validator. Never insert LLM output directly.
- Never change a published component schema; add a new version with `migrateUp`.
- Never rename a `key` (collection or field); change `label`.
- New tables need `tenant_id`, `tenantPolicy(...)`, and `.enableRLS()`; then `pnpm db:generate`.
- Keep model IDs in env, never hard-coded.
- No field is mandatory. Never add a required field; a value that was not given is stored as null. See `architecture/data-model.md`.
- 2026-10-21: every field's context (`fields.description`, what its value is, for the EXTRACT step) is mandatory: `fields_description_nonempty` refuses an empty one. A new insert path into `fields` must write one (the person's, else `writeFieldContext` in `src/lib/ai/field-context.ts`, else the label). See "Field context" in `architecture/data-model.md`.
- Never load a collection's records in bulk. A component gets its data from a query in `src/lib/records.ts` that returns only what it draws. A new component type gets a new query there and its own Suspense boundary in the Renderer.
- Never write `records.occurred_at` from application code; the trigger owns it.
- A constant exported from a `"use client"` file is not usable on the server (it becomes a client reference, and `next build` does not catch it). Put shared constants in `src/lib`.
- A colour palette changes components only (the `accent` and `track` tokens, chart series). Never re-declare page tokens (`bg`, `surface`, `line`, `ink`) per app.
- Solid components use `bg-accent text-accent-ink` (and `bg-track` for tab tracks), not `bg-ink text-bg`, so a colour template can give them its strong tone with white text.
- Never put Intl's date-time text in a component that renders on both server and client: Node and Safari word it differently and hydration fails. Use `formatDateTime` in `src/lib/format.ts`.
- If a browser tab shows unstyled swatches or black borders after an edit, it is running old component code against a regenerated stylesheet (Tailwind drops classes that no longer appear in the source). Reload the tab.
- Never hard-code a grey or white in a component: use the tokens (`bg-bg`, `text-ink`...), or an app's colour template will not reach it. Canvas drawings take their colours as props.
- A vendored React Bits component that sets a class right before a template expression (`...]${className}`) is not picked up by the Tailwind scanner; pass an equivalent utility through `className`.
- The record button is a luminous blue glass orb (`GlassOrb`), one inline SVG so every browser draws the same pixels: blue body, drifting cyan light bands, a glowing rim and white voice bars that follow the microphone level. Never build glass from an SVG displacement map through `backdrop-filter: url()`: only Chromium draws it (Safari paints nothing, Firefox drops the whole backdrop-filter). A page-magnifying loupe (a scaled DOM copy of `<main>`), Fluid Glass (three.js), a colour fluid, a mesh gradient and Shape Waves were tried before and replaced at the user's request.
- `fiber` and `drei` can pull a newer `@types/three` than the `three` we run, which breaks the type-check with errors about `Object3D`. `pnpm-workspace.yaml` pins one copy through `overrides`.
- A `fixed` element that is a direct child of a `space-y-*` container gets a bottom margin from it and stops short of the screen edge. Wrap floating layers in a `display: contents` element (see CaptureDock).
- The whole app is members only (signed in plus the pre-release code). A page in the `(app)` group is gated by its layout (`requirePageAccess()`, which redirects to `/?next=<page>`); also add it to the `matcher` in `src/proxy.ts`, which turns away a request with no session cookie early and stamps the path the gate returns to. `next` is only ever a same-origin path (`safeNext`, `src/lib/next-path.ts`). Public: `/` and the marketing pages (`/connect` and `/connect/consent` among them), `/api/auth`, `/api/prerelease/*`, `/api/health`, `/api/waitlist`, and outside the proxy's matcher `/mcp` (a bearer token, its own checks: src/app/mcp/route.ts) and the `/.well-known/oauth-*` discovery documents. The landing page's top right is "Open app" for a member, "Log out" for someone signed in without the code, and for a visitor nothing while the gate is on (the code box is the only sign-in, so a returning member enters the code again) or "Log in" once `PRERELEASE_GATE=off`. A layout does not re-run on client navigation, and a crafted RSC request can skip it, so the layout is not the only check: every page in `(app)` calls `requirePageAccess()` itself, pages with nothing private (the template gallery, `/docs`) included, and never reads the member as "maybe no one" with `pageMember()` / `getAccess()` (it would draw an empty state for an ended session instead of sending it to sign in). `agent/tests/page-gate.test.ts` checks every page source.
- The Build page's template preview is `/build?preview=<slug>`: a Vaul sheet (bottom on a phone, right panel from sm) drawn from the server action `templatePreview` with the same `TemplateOverview` as `/templates/[slug]`. Opening it pushes a history entry, so back closes it.
- `next start` on this machine reads `.env.production`, which holds Railway reference variables, not real URLs. Verify locally with `pnpm dev`.
- No Claude or Anthropic attribution in commits, PRs or issues (user rule).
- Do not commit unless the user asks.
- The waitlist lives only in Payload (`payload.waitlist`); the old `public.waitlist` (now created by `drizzle/0000_baseline.sql`, owned by payload_cms) is moved and dropped by Payload migration `20261012_100311_waitlist`. Email goes out after the response (`after()`), never in the request path, and never in a check script: `pnpm waitlist:check` uses a fake sender, `--send-test` only targets `delivered@resend.dev`.

## What is verified and what is not

Verified on 2026-10-01 on this machine:
- `pnpm typecheck`, `pnpm lint`, `pnpm build` pass.
- `pnpm smoke` (14 checks): blueprint lint, registry validation, record coercion and unknown-key stripping, RLS read and write isolation between two tenants.
- Pages render the sample Spending app; typed entries save through `/api/records`.
- `/api/capture` and `/api/apps/generate` reach DashScope and are rejected only for the placeholder key (`.env` has `sk-...`).

Verified with the user's real DashScope key on 2026-10-01 (from the `apps` and `captures` tables):
- Blueprint generation: prompt "Track my daily spending..." produced a valid app (1 collection, 5 fields, 5 components, all configs valid) on the first attempt.
- Voice capture "Five ringgit nasi lemak today.": Qwen3-ASR transcribed in 519 ms with ITN ("five" became a number the extractor read as 5); Qwen fallback routing 99% to Expenses, category food_drinks 98%; extraction returned item, amount 5 and a datetime.
- The entry needed confirmation because the required `payment_method` was correctly "not mentioned", not because of confidence. The reason is now shown in the capture card.
- Extraction took 83 s (decide with the same model took 4.4 s). Most likely cause: Qwen3.8 thinking mode on a JSON reply. Fix applied: `enable_thinking: false` on every chat request via `transformRequestBody`, a 25 s per-call timeout, and `timings.extractAttempts`. Re-measured after the fix with a text capture ("kopi peng at mamak, two fifty, cash"): decide 2.6 s, extract 1.4 s, total 4.1 s, auto-saved with amount 2.5 and payment cash. The decide step is the next latency target (Jev should bring it to ~0.3 s).
- The model once wrote a datetime from a UTC `now` with a +08:00 label (7 h off). `now` is now passed as Kuala Lumpur local ISO time, and unmentioned dates are left null for code to fill.

Verified on 2026-10-02 (local Postgres 17, dev server):
- `pnpm typecheck`, `pnpm lint`, `pnpm build` pass. `pnpm smoke` now has 38 checks: null for missing values, SQL aggregates over 121 rows, paging in all three sort modes with no gaps or repeats, calendar grouping, add and remove column including the date column, RLS through the new query functions.
- A throwaway app with 20,000 entries: every view returned 200; card values matched direct SQL; the Entries view sent 50 rows and "Load more" returned the next 50 with no overlap. Query timings are in `architecture/data-model.md`.
- `/api/records` saved an entry with one field (the rest null) and refused a blank one. Add column and remove column worked through the API; removing a column carried by 20,001 entries took 0.25 s.
- Not checked in a browser: the Schema view's add/remove controls and the "Load more" button were exercised through their APIs and server render only.
- Since 2026-10-02 `payment_method` and every other field is optional, so the confirmation case described above no longer occurs for missing values.

Verified on 2026-10-02 in headless Chrome at 390 px and 1280 px, with a throwaway session and `/api/capture` stubbed:
- No page scrolls sideways at either size (apps grid, all four views, logs, profile).
- Capture dock: overlay covers the full screen while held, live words render, thought card, tick, flight into the target app (position traced frame by frame), confirm sheet. Typed entries follow the same path.
- Settings menu lists Profile, Logs, Log out. Logs rows open to an audio player.
- `GET /api/captures/[id]/audio` returned a real stored WAV (200), honoured `Range` (206), and gave 404 for an entry without audio and 401 signed out.
- Not checked: the real microphone and the browser speech preview on a physical phone (headless Chrome used a fake device and a scripted preview); Safari.

Verified later on 2026-10-02 in headless Chrome (390 px and 1280 px, `/api/capture` stubbed):
- Mic: a 140 ms tap sent nothing and never opened the microphone; holding grew the button from 88 to 128 px and the overlay appeared only after 0.5 s. The mesh gradient canvas rendered.
- Capture card: lattice status row, tick with "Filed in...", flight, and the failed state.
- Colour templates: all five applied to the document background on the app page, the default-background switch returned it to white, and the grid went back to the default palette. The Spending app was restored to purple afterwards.
- Not checked on a physical phone: touch hold, haptics, and WebGL performance of the gradient.

Verified later still on 2026-10-02: the solid tier of all five templates (tab track, primary buttons, white labels) at 390 px and 1280 px, with an uncoloured app unchanged; hydration clean in both headless Chrome and the Playwright WebKit build on the grid, data, recordings, logs and overview pages (WebKit failed on four of them before the date-time fix).

Verified at the end of 2026-10-02 (headless Chrome, 390 px and 1280 px): the Logs tab opens the drawer, the skeleton shows while the list loads, rows open to an audio player, Escape closes it; in two coloured apps the page background stayed white and body text black while the tab track took the palette tone with white labels. Drag-to-dismiss of the drawer on a touch screen was not exercised.

Not verified: Jev request/response end to end (built from its docs; no TypeSafe key yet), Malay/Manglish audio (only an English utterance was tried), qwen3.8-max JSON reliability on complex prompts (multi-collection apps).

## How to test

```bash
docker compose up -d && pnpm db:setup && pnpm db:seed-sample
pnpm smoke                       # no AI keys needed
pnpm dev                         # http://localhost:3000
curl -X POST localhost:3000/api/capture -H 'content-type: application/json' -d '{"text":"nasi lemak, five ringgit, cash"}'
```
- A model never writes UI code. A niche view is a `custom` component: a spec of queries and blocks from a fixed vocabulary (`src/lib/registry/custom.ts`), drawn by `CustomComponent.tsx`. To give views a new ability, add a block type or query option there, to `lintCustom`, `customData` and the DESIGN-VIEW prompt.
- The home page chat route passes `originalMessages` to `createUIMessageStream`. Without it, the reply after a tapped answer starts a second assistant message and every earlier part is drawn twice.
- All runtime AI is Qwen through `src/lib/ai/qwen.ts`. Do not add another provider for new features.
- `ParticleText` sets `h-full min-h-[240px]` on itself; a height passed through `className` must be marked important (`h-20!`), or on phones `h-full` wins and the canvas is 0px tall (the headline disappears).
- Home page conversations are saved in `conversations` (`src/lib/conversations.ts`) by the `/api/build` route's `onEnd`, keyed by an id the browser makes. Rows are per user within the tenant; `saveConversation` never overwrites another user's row.

