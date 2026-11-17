# Local development

Prerequisites: Node 24 (`engines` in `package.json`; Railway and CI use it too), pnpm 10, Docker.

```bash
cp .env.example .env      # fill DASHSCOPE_API_KEY; TYPESAFE_AI_API_KEY optional
docker compose up -d      # Postgres :5434, PgBouncer :6434, MinIO :9100 (console :9101, minioadmin/minioadmin), bucket "captures" auto-created
pnpm install
pnpm db:setup             # migrations (scripts/migrate.ts) + demo tenant
pnpm db:seed-sample       # optional sample "Spending" app
pnpm dev                  # http://localhost:3000
```

Ports 5433/9000/9001 were taken by other projects on the original machine, hence 5434/9100/9101 in docker-compose.yml.

The app reaches Postgres through PgBouncer in transaction mode (`:6434`), as it does on Railway, so anything that
breaks under transaction pooling breaks locally first. Migrations, Payload and the admin read pool connect directly
(`:5434`, `DATABASE_DIRECT_URL`); docs/setup/railway.md#pgbouncer says why. To skip PgBouncer, point `DATABASE_URL` at
`:5434` and leave `DATABASE_DIRECT_URL` unset. `psql postgres://postgres:postgres@localhost:6434/pgbouncer -c "show pools"`
shows its pools.

## Environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `DATABASE_URL` | the app's queries, through PgBouncer | `postgres://postgres:postgres@localhost:6434/dataapp` |
| `DATABASE_DIRECT_URL` | Postgres directly: migrations, Payload, admin read pool | `postgres://postgres:postgres@localhost:5434/dataapp` (unset = `DATABASE_URL`) |
| `DB_POOL_MAX` | app connections per process (pages, API and capture jobs share it) | `10` |
| `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT` | S3 API (server-side; browser-reachable) | `http://localhost:9100` |
| `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_FORCE_PATH_STYLE` | credentials and bucket | us-east-1, minioadmin, minioadmin, captures, true |
| `DASHSCOPE_API_KEY` | Qwen chat (and the voice agent's realtime ASR) | required |
| `DASHSCOPE_BASE_URL` | region | `https://dashscope-intl.aliyuncs.com` |
| `QWEN_MODEL_GENERATE`, `QWEN_MODEL_EXTRACT` | model ids | qwen3.8-max, qwen3.8-flash |
| `OPENROUTER_API_KEY`, `OPENROUTER_STT_MODEL` | voice-capture speech-to-text | required for voice captures, x-ai/grok-stt-2.0 |
| `TYPESAFE_AI_API_KEY` (older `TYPESAFE_API_KEY` still read), `JEV_MODEL` | Jev | optional, jev-latest |
| `CAPTURE_AUTOSAVE_THRESHOLD` | auto-save gate: a capture whose calibrated routing confidence is under it is held for confirmation (`CAPTURE_HOLD_BELOW` is its old name, still read) | 0.6 |
| `RATE_LIMIT_MCP_PER_MINUTE` | requests per user per minute to `/mcp` (every request, not only tool calls) | 120 |
| `RATE_LIMIT_CLIENT_DISCOVERY_PER_MINUTE` | authorize requests naming an AI client metadata URL not seen before, per IP address per minute | 10 |
| `RATE_LIMIT_REGISTER_PER_MINUTE` | AI client registrations (`POST /api/auth/oauth2/register`) per IP address per minute | 10 |
| `MCP_ALLOWED_ORIGINS` | browser origins (hostnames) besides the app's own that may call `/mcp`; set `localhost` only for MCP Inspector's web UI on another port | unset |
| `RESEND_API_KEY` | Resend, for the waitlist confirmation email | unset = no email sent (signups still work) |
| `WAITLIST_FROM_EMAIL`, `WAITLIST_REPLY_TO` | sender and reply address of that email | `storelah <team@storelah.com>`, `team@storelah.com` |

## Scripts

`pnpm dev`, `pnpm build`, `pnpm start`, `pnpm lint`, `pnpm typecheck`, `pnpm db:generate` (after schema changes), `pnpm db:migrate`, `pnpm db:seed`, `pnpm db:seed-sample`, `pnpm smoke`, `pnpm email:preview` (renders the waitlist email to `.email-preview/`), `pnpm waitlist:check` (the waitlist API and confirmation step, no email sent).

## Schema changes

Edit `src/lib/db/schema.ts`, run `pnpm db:generate --name=<change>`, review the SQL in `drizzle/`, run `pnpm db:migrate`. Functions, triggers and grants go in a `drizzle-kit generate --custom` migration. Never edit `drizzle/0000_baseline.sql` or an applied migration: databases record them by timestamp, so a change there never reaches a database that already has them (see `docs/setup/railway.md`, Migrations). `pnpm db:migrate --dry-run` shows what would run.

## MCP layer

`pnpm mcp:check` runs the whole OAuth and tool flow against a running dev server (docs/architecture/mcp.md). Run the
server on the origin in `BETTER_AUTH_URL` (the issuer and the MCP resource are built from it), for example
`BETTER_AUTH_URL=http://localhost:3100` and `pnpm dev --port 3100`.
