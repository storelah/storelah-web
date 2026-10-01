# Working notes for agents

Last updated 2026-10-01.

## Fixed decisions (do not re-litigate)

- Web first, Next.js 16 App Router, TypeScript everywhere. Mobile comes later.
- Single shared Postgres; `tenant_id` on every table; row-level security enforced through the non-superuser role `app_user`.
- Schema as data: user tables are `collections` rows, columns are `fields` rows, entries are `records` rows with a JSONB `data` column. Adding a field is an INSERT. Field keys are permanent, labels are cosmetic.
- Fixed component registry with a JSON Schema and version per component type. The LLM only fills configs.
- AI vendors: Qwen via Alibaba Cloud Model Studio (`DASHSCOPE_API_KEY`) for generation, extraction and speech-to-text; Jev by TypeSafe AI (`TYPESAFE_API_KEY`) for routing and labelling. Storage: MinIO (S3-compatible) on Railway. Not Vercel, not Cloudflare R2, not other LLM vendors. See `decisions/`.

## Where things live

| Concern | File |
| --- | --- |
| Tables, RLS policies, field types | `src/lib/db/schema.ts` |
| Tenant-scoped transaction (`withTenant`) | `src/lib/db/client.ts` |
| Tenant resolution (single demo tenant until auth exists) | `src/lib/db/tenant.ts` |
| Component registry + versions + migrateUp | `src/lib/registry/components.ts` |
| Field types, record JSON Schema | `src/lib/registry/fields.ts` |
| Ajv validators (configs, records, LLM output) | `src/lib/registry/validate.ts` |
| Prompt to app (blueprint schema, lint, apply) | `src/lib/ai/blueprint.ts` |
| Capture pipeline (decide, extract, validate, save/hold) | `src/lib/ai/pipeline.ts` |
| Qwen provider + validated JSON loop | `src/lib/ai/qwen.ts` |
| Qwen3-ASR | `src/lib/ai/asr.ts` |
| Jev client | `src/lib/ai/jev.ts` |
| S3 / MinIO | `src/lib/storage/s3.ts` |
| Browser recorder (16 kHz WAV) | `src/lib/audio/recorder.ts` |
| Read queries | `src/lib/apps.ts` |
| Chart / summary / calendar maths | `src/lib/aggregate.ts` |
| Route handlers | `src/app/api/**` |
| Pages | `src/app/page.tsx`, `src/app/apps/page.tsx`, `src/app/apps/[slug]/page.tsx` |
| Renderer (config rows to React) | `src/components/renderer/*` |
| Design system primitives | `src/components/ui/*`, tokens in `src/app/globals.css` |
| React Bits components (vendored) | `src/components/reactbits/*` |
| Migrations (generated + custom grants) | `drizzle/` |
| Scripts: seed, seed-sample, smoke | `scripts/` |

## Conventions

- Every value that reaches the database or the renderer passes an Ajv validator. Never insert LLM output directly.
- Never change a published component schema; add a new version with `migrateUp`.
- Never rename a `key` (collection or field); change `label`.
- New tables need `tenant_id`, `tenantPolicy(...)`, and `.enableRLS()`; then `pnpm db:generate`.
- Keep model IDs in env, never hard-coded.
- No Claude or Anthropic attribution in commits, PRs or issues (user rule).
- Do not commit unless the user asks.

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

Not verified: Jev request/response end to end (built from its docs; no TypeSafe key yet), Malay/Manglish audio (only an English utterance was tried), qwen3.8-max JSON reliability on complex prompts (multi-collection apps).

## How to test

```bash
docker compose up -d && pnpm db:setup && pnpm db:seed-sample
pnpm smoke                       # no AI keys needed
pnpm dev                         # http://localhost:3000
curl -X POST localhost:3000/api/capture -H 'content-type: application/json' -d '{"text":"nasi lemak, five ringgit, cash"}'
```
