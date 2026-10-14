# Admin dashboard (Payload CMS)

The admin dashboard at `/admin` is Payload CMS 3, mounted in the same Next.js app (`src/app/(payload)`; the app itself is in `src/app/(app)`, so URLs are unchanged).

## Two schemas, one database

| | Schema `public` | Schema `payload` |
| --- | --- | --- |
| Holds | the app: users, workspaces, apps, entries, captures, conversations, usage rollup and debug log, admin audit | Payload: `admins`, `ai_models` (model prices), preferences, locks, its migrations table |
| Migrations | `drizzle/` (drizzle-kit, `pnpm db:migrate`) | `src/payload/migrations/` (`pnpm payload:migrate`) |
| Connects as | the app's login, with RLS per tenant inside `withTenant` | the `payload_cms` role (no login of its own; the app's login switches into it) |

`payload_cms` owns the `payload` schema and has no privileges on `public`: Postgres refuses it any read or write of app data (`drizzle/0000_baseline.sql`). drizzle-kit only manages `public` (`schemaFilter` in `drizzle.config.ts`); the app reads model prices from `payload.ai_models` through `src/lib/db/payload-tables.ts`.

A deploy runs both: the pre-deploy step `pnpm release` runs `pnpm db:migrate` and `pnpm payload:migrate`, then the seeds and the tenant isolation check, before `pnpm start -H ::` (`railway.json`, [docs/setup/railway.md](../setup/railway.md)).

## Sign-in

No Payload passwords. `src/payload/auth.ts` is a custom auth strategy: a request is an admin when its Better Auth session belongs to an admitted user whose `auth_users.role` is `admin` (read from the database on every request) and no simulate-account cookie is present. Admins are granted only with `pnpm admin:grant <email>`.

## Pages

- Native Payload collection: **Models & prices** (`ai-models`). Saving a price clears the usage logger's price cache.
- **Show in app builder** (`buildEnabled`) on the same collection decides which models the app builder's picker offers. It is a column in the list with a checkbox that saves on click (`src/payload/components/BuildEnabledCell.tsx`: Payload 3.90 has no inline list editing, so the cell PATCHes the row through Payload's REST API and the collection's hooks run as for an edit-page save); several rows can also be set at once with Payload's Edit (bulk) on selected rows. Only models in `BUILD_MODELS` (`src/lib/ai/models.ts`, which keeps their capabilities) can be on; the collection refuses the rest with a message, and the edit page shows the field only for them. A save clears the app's 30 s cache of the enabled list in this process; other processes pick it up within 30 s. Rules: `src/lib/ai/build-models.ts` and [providers-and-keys](../ai/providers-and-keys.md).
- Custom views (`src/payload/views`), drawn with the app's own components (`src/admin-panel`) inside Payload's frame: **Users** (the dashboard), a user's page with **Simulate account**, **Usage** (totals by flow, model and user from the daily rollup, then "Recent errors & samples" from the debug log with a line stating the logging mode and retention), one logged call's payload (`/admin/usage/:id`, a 404 once purged), and **Costs** (below).
- The custom views read app data through `src/lib/db/read.ts`, a pool whose sessions are `default_transaction_read_only`: they can show everything and change nothing. Writes an admin makes (starting a simulation, its audit row) go through the app's guarded API routes.
- Styling: `src/app/(payload)/admin.css` brings the app's tokens (`src/app/tokens.css`) and Tailwind utilities without Tailwind's reset; `.app-view` scopes a minimal reset to the custom views.

## Costs

`/admin/costs` (`src/admin-panel/costs/CostsPage.tsx`) shows what the app costs in USD over a period (today, 7 days, 30 days, all time), read from `src/lib/usage/costs.ts`:

- Averages for the macro view: total cost, active users, cost per user and per conversation, conversation length, ASR seconds and TTS characters/audio per conversation with their cost, LLM tokens per user split app building vs ingestion, and app time per user per active day.
- Where the money went (ASR / TTS / LLM / Jev / other) as one stacked bar with each amount written out.
- Latency (below): tiles for the average (p95) time of one ingestion request and one app build; a table per request kind (count, avg, p50, p95, errors); "Where the time goes", one row per step (stage timings and model calls) with a bar per average, slowest first.
- A per-user table (conversations, talking and app time, active days, ASR, TTS, LLM tokens build / ingest, average (p95) ingestion and build time, cost with a breakdown bar). A user's row filters the conversation list to them (`?user=`).
- Conversations newest first, 25 a page (`?before=` is the last row's start), each summed up in one sentence with its breakdown; one opens `/admin/costs/conversations/:id`: its average and p50 / p95 turn latency, the breakdown with quantities, one line per (step, model, unit) with calls, units and cost, and the conversation's calls the debug log kept (usually none), each linking to `/admin/usage/:id`.
- Each section loads on its own: a query that throws shows an error panel there and the rest of the page still renders.
- Export: `GET /api/admin/costs/export?period=7d&kind=conversations|users|latency&format=csv|json[&user=<id>]` (admins only, `guardAdminApi`). CSV has one column per figure, cost columns in USD, latency columns in ms (users: `ingest_*` / `build_*` count, avg, p95; conversations: `timed_turns`, `turn_latency_avg|p50|p95_ms`; `latency`: one row per request kind and step); text a spreadsheet would run as a formula is prefixed with `'`.

The component colours are fixed per component (`costs-format.ts`), never by rank.

### Usage data model

Money and usage figures come from **incremented aggregates**, never from per-call rows, so the reports cost the same at a million calls a day as at a hundred.

| Table | Grain | Written by | Read by |
| --- | --- | --- | --- |
| `ai_usage_daily` | one row per Kuala Lumpur day, user, flow, step, model, unit: calls, errors, input/output tokens, quantity, cost, currency; latency of the timed calls (`timed_calls`, `duration_ms_sum`, `duration_ms_max`, `latency_hist`) | the usage queue, every flush (`src/lib/usage/queue.ts`) | `/admin/usage`, `/admin/costs`, the users dashboard |
| `latency_daily` | one row per KL day, user, scope (`request` / `step`), name: samples, errors, timed, `duration_ms_sum`, `duration_ms_max`, `latency_hist` | the same flush, same transaction (`logTiming`) | `/admin/costs` latency |
| `model_usage` | one row per model: running token totals for the free-quota picker | the same flush, same transaction | the prompt bar (`src/lib/ai/usage.ts`) |
| `voice_conversations` | one row per agent session: the agent's counters plus cost, breakdown and `lines`, and its turn latency (`timed_turns`, sum, max, histogram) | the agent's meter, every minute and at the end (`agent/usage/meter.ts`) | `/admin/costs` |
| `user_activity_daily` | one row per user per KL day: active seconds | `POST /api/activity` | `/admin/costs` |
| `ai_usage_log` | one row per **kept** call, with its trimmed payload | the same flush, same transaction | "Recent errors & samples", the payload view, a conversation's sampled calls |

- **The flush.** A model call only pushes onto an in-memory buffer (`logModelCall`, synchronous, never throws). Every 2 s (or at 50 rows) the queue costs the batch from the cached price list (`payload.ai_models`, 60 s cache), groups it in memory by the rollup key, and writes in ONE transaction: one `INSERT INTO ai_usage_daily ... ON CONFLICT (day, user_id, flow, step, model, unit) DO UPDATE SET calls = ai_usage_daily.calls + excluded.calls, ...` (every counter and the cost added; the groups sorted by key so concurrent writers lock in one order), the `model_usage` upsert, and the kept log rows. A failed batch is retried whole, so it is never counted twice. Costs are fixed at write time: a later price change never rewrites history.
- **The key.** `user_id` is null for calls nobody opened a request for (scripts, background); the unique constraint is `NULLS NOT DISTINCT` (Postgres 15+), so those share one row per key. No foreign key on `user_id`: deleting a user must neither drop billed spend nor merge it into the no-user row. `tenant_id` is informational (the latest call's tenant). The day is the KL calendar day of the call (UTC+8, no DST).
- **Units.** `tokens` (chat and Jev; `quantity` 0), `seconds` (realtime ASR, audio sent) or `chars` (TTS, characters sent to the provider). Cost = tokens × in/out price, or quantity × input price, per 1M. **Models & prices** has a matching `unit` field; `pnpm models:seed` sets the voice prices (ASR $90 / 1M s, Qwen TTS $10 / 1M chars, Kokoro $0.62, browser and Chatterbox $0, Jev $0.042 in) without touching a price an admin set.
- **Voice conversations** carry their own money: the meter subscribes to its conversation id in the queue (`observeUsage`), so it sees every call logged under it (its own speech and LLM rows and `askJev`'s), adds each to a line per (step, model, unit), and at each checkpoint costs what came in since the last one with the queue's cached prices (`costOf`, the same rule as the rollup). The row stores `cost_usd`, `breakdown` and `lines`; the same calls also reach the rollup (and the debug log per its setting) with `request_id` = conversation id.
- **Breakdown buckets** (`CostBreakdown`): audio seconds or an `asr*` step → `asr`; characters or a `tts*` step → `tts`; a Jev call (`decide*`/`jev*` step or a jev/typesafe model) → `jev`; any other token-billed call → `llmBuild` (flows `build_chat`, `build_app`, `design_view`) or `llmIngest` (flow `ingest`: web capture and voice); anything else (tokens of flow `other`) → `other`. One rule in TypeScript and SQL (`src/lib/usage/conversations.ts`). "LLM per user" counts every tokens row (LLM and Jev) split by flow, build vs ingestion.
- **Periods** are whole KL days: "today" is the current KL calendar day, "7d" / "30d" the last 7 / 30 KL days including today, "all" everything (`periodStartDay` in `src/lib/usage/report.ts`). Conversations count by their start, from KL midnight of the first day.
- **App time** (`user_activity_daily`) comes from the app's heartbeat (`src/components/ActivityHeartbeat.tsx` → `POST /api/activity`): counted while the tab is visible and the user did something in the last 2 minutes, sent once a minute and on leaving with `sendBeacon`; the server clamps a call to 75 s and to the time since the row was last updated. Never sent while simulating.
- These tables are not under RLS and not readable by `payload_cms` (`drizzle/0000_baseline.sql` grants them like `ai_usage_log`); the views read them through the read-only pool.

### Latency

How long things take, kept as aggregates like the money (`src/lib/usage/latency.ts`), so it costs nothing per call to read.

- **Histogram.** Every latency row carries a fixed, log-spaced histogram `latency_hist bigint[12]`: buckets ≤100, ≤200, ≤300, ≤500, ≤750, ≤1000, ≤1500, ≤2000, ≤3000, ≤5000, ≤10000 ms and >10000, plus the timed count, the sum (the average is exact: sum / timed) and the max. The upsert adds histograms element-wise with `usage_hist_add(a, b)` and reports sum a period's rows with the aggregate `usage_hist_sum(hist)` (both SQL functions in `drizzle/0000_baseline.sql`; EXECUTE is public).
- **Percentiles** (p50, p95) are estimated: the bucket holding the rank is found and the value interpolated linearly inside it (the open last bucket ends at the max). The error is at most that bucket's width: ±100 ms under 300 ms, then at most half the bucket's lower bound (a p95 in the 3–5 s bucket is within 2 s), usually far less.
- **Model calls** (`ai_usage_daily`): a call's own `durationMs` goes into its rollup row's histogram. A call logged with `durationMs: null` is counted and costed but not timed (`timed_calls` ≤ `calls`): the voice agent's per-minute ASR / TTS billing checkpoints and discarded preemptive LLM streams.
- **Timing samples** (`latency_daily`, `logTiming` / `recordRequest` / `recordStep` / `timeRequest` in `queue.ts`) are not calls: no cost, never in `ai_usage_daily`, so nothing is counted twice. They share the queue's buffer, flush, transaction and retry. `samples` counts every request (errors included), `timed` those with a duration.
- **Request kinds** (scope `request`, one user request end to end):

| Kind | Timed where | From → to |
| --- | --- | --- |
| `ingest.web_text`, `ingest.web_voice` | `src/app/api/capture/route.ts` | handler entry (upload included) → result line sent; error = threw, or the capture saved nothing (`failed`) |
| `ingest.voice_turn.save` / `.clarify` / `.correct`, `voice.answer` | voice agent (`agent/usage/meter.ts`, from the turn log) | end of the user's turn → first audio of the reply; a reply never heard is an untimed error |
| `build.app` | `src/app/api/apps/generate/route.ts`, the build chat's `build_app` tool (`src/lib/ai/build-chat.ts`) | blueprint → checks → rows saved |
| `build.view.blocks` | `src/app/api/apps/[slug]/views/design/route.ts`, the chat's `design_view` tool (retry included) | one designed view |
| `build.chat_reply` | `src/app/api/build/route.ts` (`onEnd`) | request → the reply stream ended, tools included; aborted replies are not counted |

  "Ingestion" on the dashboard is every `ingest.*` kind (web text, web voice, voice turns); "app build" is `build.app`.
- **Steps** (scope `step`, a stage that is not a billed call): `capture.transcribe` / `capture.decide` / `capture.extract` (a web capture's `captures.timings`), and from the voice agent `asr.final`, `tts.first_audio` (`.cached`), `llm.first_token`, `voice.jev_wait`, `voice.db_save` (see `agent/README.md`, "Latency"). "Where the time goes" lists these next to every timed model call (step · model), so a capture's stage time and the model calls inside it read side by side.
- **Queries** (`src/lib/usage/costs.ts`): `latencyOverview(period)` (ingestion and build figures, per request kind, per step), `userLatency(period)` (per user: ingestion and build), `userCosts` rows carry `latency`, and `ConversationSummary.turnLatency` comes from the conversation's own row.
- **Backfill** (migration 0018): the debug log's kept calls filled the existing rollup rows' latency (complete before 0017, sampled after; the billing checkpoints and preemptive streams excluded), and web captures' `timings` became `ingest.web_*` requests and `capture.*` steps (user = the tenant's only user; `total` then measured `runCapture` without the upload; a capture that ended early is an untimed sample). Voice turns have no backfill: the turn log is a file.

### The per-call debug log

`ai_usage_log` is optional and bounded. It is for looking at what a call sent and returned, not for figures. Set per process (the web server and the agent each read their own environment):

| Variable | Values | Default |
| --- | --- | --- |
| `USAGE_CALL_LOG` | `off` (nothing), `errors` (failed calls), `sample` (failed calls + every call of a sample of requests), `all` | `sample` |
| `USAGE_CALL_LOG_SAMPLE` | share of requests sampled in `sample` mode, 0..1 | `0.02` |
| `USAGE_CALL_LOG_DAYS` | rows older than this many days are deleted | `14` |

- Sampling is by request (an FNV hash of the request id), so a sampled build or voice conversation keeps all of its calls and every process agrees on which.
- The payload is trimmed (`src/lib/usage/payload.ts`) and built only for kept calls; the AI SDK middleware passes it as a function, so an unlogged call never pays for it.
- Retention is lazy: after a successful flush, at most once an hour per process, the queue deletes rows older than the retention by the `at` index, 5 000 per statement, at most 20 statements a run (`purgeCallLog`). An idle process never purges, which is fine: an idle process writes nothing either.
- Migration 0017 rolled every existing log row into `ai_usage_daily` (and rebuilt existing conversations' `lines` and split their `llm` into `llmIngest`), so no history was lost; the log's old rows are then purged like any others.

## Commands

- `pnpm payload migrate:create <name>` after changing a Payload collection, then `pnpm payload:migrate`.
- `pnpm payload generate:importmap` after adding or moving an admin component; `pnpm payload generate:types` for `src/payload/payload-types.ts`.
