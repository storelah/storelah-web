# storelah — MVP demo

One web app in which a user describes a tracker in a sentence, gets a working mini-app, and then adds entries by voice or text that land in the right table automatically.

```
prompt ──▶ Qwen (blueprint JSON) ──▶ Ajv + registry lint ──▶ rows: apps / collections / fields / components
voice  ──▶ Grok STT (OpenRouter) ──▶ Jev (which table? which labels? + confidence) ──▶ Qwen (extract open fields) ──▶ Ajv ──▶ record row | ask user
```

## The foundation (read this first)

**Schema as data.** There is one fixed Postgres schema ([src/lib/db/schema.ts](src/lib/db/schema.ts)). A user's mini-app never creates tables or columns:

| Concept | Stored as | Notes |
| --- | --- | --- |
| An app | a row in `apps` | keeps the original prompt |
| A user table ("collection") | a row in `collections` | `key` is a stable id, `label` is cosmetic; `date_field_key` names the field that says when an entry happened |
| A column ("field") | a row in `fields` | `type` is one of text, number, currency, date, datetime, boolean, select; `options` holds choices / unit / currency. No field is mandatory. Columns can be added and removed from the Schema view |
| An entry | a row in `records` | values in one JSONB column keyed by field key, null where not given; `occurred_at` is a typed, indexed copy of the date field |
| A piece of UI | a row in `components` | registry `type` + `version` + JSON `config` validated against that version's JSON Schema |
| A capture | a row in `captures` | transcript, decision-model probabilities, extraction, per-stage timings, outcome |

Adding a field for a user is an `INSERT`. Renaming is a label change. Charts, tables, forms and calendars are config rows that reference collections and fields by key.

**Each component fetches only what it draws.** A summary card runs one SQL aggregate, a chart one `GROUP BY`, a table loads one page of 50 by cursor, a calendar one month ([src/lib/records.ts](src/lib/records.ts)). Opening an app costs the same at 100 entries and at 100,000. Each component is a Server Component behind its own Suspense boundary, so the page shell appears at once and cards stream in.

**Row-level security.** Every table has `tenant_id` and an RLS policy. The app runs queries as the non-superuser role `app_user` inside `withTenant()` ([src/lib/db/client.ts](src/lib/db/client.ts)), which sets the tenant for that transaction only. `pnpm smoke` proves a second tenant cannot read or write the first tenant's rows.

**Component registry.** [src/lib/registry/components.ts](src/lib/registry/components.ts) defines the only UI blocks a mini-app may use (`form`, `table`, `chart`, `summary_card`, `calendar`), each with a TypeBox schema and a version. The same schema is (a) shown to the LLM, (b) enforced on save, (c) enforced before render, and (d) the hook for `migrateUp` when a component gets a new version. The LLM never emits code.

**One validator for every entry path.** Typed form, text capture and voice capture all pass through `validateRecord()` ([src/lib/registry/validate.ts](src/lib/registry/validate.ts)), whose schema is derived from the collection's field rows.

## The frames

1. **Build** (`/build`): a white prompt bar; a "thought line" shows the build steps while Qwen designs the app.
2. **Apps** (`/apps`): one card per app; the newest is highlighted. The record button sits in the middle of the bottom bar: tap to start, speak, tap to send, and the entry is routed to the right app, then flies into its card.
3. **Data** (`/apps/<slug>`): Overview / My data / Recordings / Settings views, and the same record button (`Aa` to type). While it records, the page blurs behind a mesh gradient with the waveform and "Tap to send".
4. **Notifications** (bottom bar, `/notifications`; `/logs` still lands there): everything said or typed, one row each named for the app it was saved into (or "Unsaved") with one quiet status, and audio playback; an entry opens in a drawer.
5. **Settings** (`/profile`: the gear at the top right of Notifications, or the Profile tab from `sm` up): the account, Chats, templates and Log out.

The bottom bar holds Apps · record · Notifications on a phone, and Apps · Build · record · Notifications · Profile (plus a round Admin button for an admin) from `sm` up; on a phone, Build is the Apps page's "+" button.

Design system: white, light grey, black; rounded and soft. Tokens in `src/app/globals.css`, primitives in `src/components/ui`, React Bits micro components vendored in `src/components/reactbits`. See `docs/design/design-system.md`.

## Docs for agents and humans

`docs/` holds the project memory: architecture, AI providers and request shapes, decisions, research, setup, design. Start at `docs/README.md` and `docs/agents/working-notes.md`.

## Running it

Prerequisites: Node 24, pnpm 10, Docker.

```bash
cp .env.example .env          # then fill in DASHSCOPE_API_KEY (and TYPESAFE_AI_API_KEY if you have Jev access)
docker compose up -d          # Postgres on :5434, MinIO on :9100 (console :9101, minioadmin/minioadmin)
pnpm install
pnpm db:setup                 # migrations (tables, RLS policies, app_user role) + demo tenant
pnpm db:seed-sample           # optional: a hand-written "Spending" app, no AI key needed
pnpm smoke                    # optional: foundation checks (validation, RLS), no AI key needed
pnpm dev                      # http://localhost:3000
```

### API keys

| Variable | Used for | Where to get it |
| --- | --- | --- |
| `DASHSCOPE_API_KEY` | Qwen chat models (app generation, field extraction) and the voice agent's realtime speech | Alibaba Cloud Model Studio console. Singapore-region keys use the default `DASHSCOPE_BASE_URL`; China-region keys set it to `https://dashscope.aliyuncs.com` and pick China-region model names. |
| `OPENROUTER_API_KEY` | Voice-capture speech-to-text (`x-ai/grok-stt-2.0`). Required for voice captures: there is no fallback, so without it every voice entry fails after its job's retries | openrouter.ai/keys |
| `TYPESAFE_AI_API_KEY` | Jev, the decision model that routes an entry to a table and assigns label values with calibrated probabilities | console.typesafe.ai (early access). Optional: without it the same questions are answered by Qwen with self-reported confidence. |
| `S3_*` | Audio storage (MinIO locally, a Railway Bucket in production) | docker compose / the Railway Bucket's variables |
| `DATABASE_URL`, `DATABASE_DIRECT_URL` | Postgres through PgBouncer, and Postgres directly (migrations, Payload) | docker compose / Railway Postgres and PgBouncer services |

Models default to `qwen3.8-max` (generation), `qwen3.8-flash` (extraction) and `x-ai/grok-stt-2.0` on OpenRouter (capture speech-to-text, no fallback; `docs/ai/providers-and-keys.md`). Model Studio's strict `json_schema` mode is not offered in the Singapore region, so the app uses JSON mode and validates every response with Ajv, retrying once with the errors.

## Deploying on Railway

The full setup is in [docs/setup/railway.md](docs/setup/railway.md): services (Postgres, PgBouncer, a Railway Bucket, this repo as `storelah-web`), variables, and the deploy settings in `.railway/railway.ts`.

In short: Railpack builds with `pnpm build` on Node 24 (`engines`) and pnpm from `packageManager`. Before traffic moves, the pre-deploy command `pnpm release` runs the Drizzle migrations (`scripts/migrate.ts`), Payload's migrations, the idempotent seeds and the tenant isolation check (`scripts/check-isolation.ts`); any failure keeps the previous deployment live. The app starts with `pnpm start -H ::`. CI (`.github/workflows/tests.yml`) runs that same `pnpm release` on a database already migrated by the base branch, so a migration that cannot apply to production fails the pull request.

Railway's Singapore region keeps the app, database and bucket within a few milliseconds of each other and of Malaysian users.

## Layout

```
src/lib/db/            schema (tables + RLS), client (withTenant), tenant resolution
src/lib/registry/      component schemas + versions, field types, Ajv validation, column add/remove impact
src/lib/records.ts     record reads: one small SQL query per component (aggregate, GROUP BY, keyset page, month)
src/lib/schema-edit.ts add / remove a column (row operations, no DDL)
src/lib/ai/            qwen (validated JSON), asr (grok-stt-2.0 via OpenRouter, hedged), jev (decision model), blueprint (prompt -> app), pipeline (capture)
src/lib/storage/       S3 / MinIO
src/app/               pages and route handlers
src/components/        prompt form, capture bar, config-driven renderer
scripts/               migrate (the deploy's migration step), seed, seed-sample, smoke, check-isolation
drizzle/               SQL migrations generated from the schema (+ grants for app_user)
```

## What is deliberately not here yet

Auth (the demo uses one seeded tenant; `currentTenantId()` is the single place to change), mobile, offline sync, photo capture and config editing after creation. The research report covers the choices for each.
