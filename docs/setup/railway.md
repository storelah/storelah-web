# Deploying on Railway

`docker-compose.yml` is local only; Railway never reads it. A deployed environment replaces its services:

| `docker-compose.yml` service | On Railway |
| --- | --- |
| `postgres` | Railway Postgres service, on a volume |
| `pgbouncer` | `pgbouncer` service from the same Docker image (see [PgBouncer](#pgbouncer)) |
| `minio` + `minio-init` | Railway Bucket (the bucket exists on creation; no init step) |

## Services

One Railway project, Singapore region, four services:

| Service | What | Reached by the app at |
| --- | --- | --- |
| `Postgres` | Railway Postgres template | `postgres.railway.internal` (private network, `${{Postgres.DATABASE_URL}}`): migrations, Payload, admin read pool |
| `pgbouncer` | Docker image `edoburu/pgbouncer` | `pgbouncer.railway.internal:5432` (private network): every app query |
| `sorted-pod` | Railway Bucket | the bucket's `ENDPOINT` (HTTPS, server-to-server; `${{sorted-pod.*}}`) |
| `storelah` | this repo | public `*.up.railway.app` domain |

The prefix in `${{sorted-pod.*}}` must be the bucket's name on the canvas, exactly. A reference to a name that does not exist resolves to an empty string without any error, so a renamed bucket shows up as empty `S3_*` values at runtime. Check with `railway variables` after any rename.

## Variables

Paste `.env.production.example` into the app service's **Variables → Raw Editor**, then fill in `DASHSCOPE_API_KEY` and `OPENROUTER_API_KEY` (required for voice captures, no fallback), and `TYPESAFE_API_KEY` if used. Everything else is a reference variable or a fixed value. A filled-in local copy can live in `.env.production`, which is gitignored.

Only these differ from `.env.example`:

| Variable | Local | Railway | Why |
| --- | --- | --- | --- |
| `DATABASE_URL` | PgBouncer on `6434` | `postgres://${{Postgres.PGUSER}}:${{Postgres.PGPASSWORD}}@${{pgbouncer.RAILWAY_PRIVATE_DOMAIN}}:5432/${{Postgres.PGDATABASE}}` | Through PgBouncer. References only, so each environment uses its own database. |
| `DATABASE_DIRECT_URL` | Postgres on `5434` | `${{Postgres.DATABASE_URL}}` | Bypasses PgBouncer: migrations, Payload, admin read pool. |
| `DB_POOL_MAX` | `10` | `10` | App connections per replica: pages, API and the capture jobs share them. PgBouncer queues the excess. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | MinIO | `${{sorted-pod.ENDPOINT}}`, `.REGION`, `.BUCKET` | Each environment writes to its own bucket. |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | `minioadmin` | `${{sorted-pod.ACCESS_KEY_ID}}`, `.SECRET_ACCESS_KEY` | |
| `S3_FORCE_PATH_STYLE` | `true` | `false` | MinIO speaks only path-style; Railway Buckets address the bucket by subdomain. |
| `S3_PUBLIC_ENDPOINT` | MinIO URL | unset | Defaults to `S3_ENDPOINT`, which is already public HTTPS. Only presigned uploads (future mobile app) use it. |
| `PORT` | unset | unset | Railway injects it; `next start` reads it. |
| `BETTER_AUTH_SECRET` | local value | fresh `openssl rand -hex 32` | Signs session cookies. Never shared between environments. |
| `BETTER_AUTH_URL` | `http://localhost:3000` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` | The app's own origin; Google redirects back to `<it>/api/auth/callback/google`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | dev OAuth client | production OAuth client | Google Cloud Console > Credentials. Add the redirect URI above for each origin. Without them the public page loads but sign-in fails. |
| `PRERELEASE_CODE` | 6 digits | 6 digits | Checked server-side only by `POST /api/prerelease/pass` (the landing page: hold the wordmark for 3 s; a signed-in user is admitted there at once, anyone else after Google sign-in). Every app page needs it. Must be exactly 6 digits. |
| `RESEND_API_KEY` | unset (no email) | the Resend key | Sends the waitlist confirmation. Exactly this name (not `RESEND_API_KEYS`). Unset: signups work, nothing is sent. |
| `WAITLIST_FROM_EMAIL`, `WAITLIST_REPLY_TO` | defaults | `storelah <team@storelah.com>`, `team@storelah.com` | The From domain must be verified in Resend, see below. |

## PgBouncer

Every app query goes through PgBouncer in **transaction** mode: a Postgres connection is lent to a client for one
transaction, then returned. Replicas can then grow without each one holding its own Postgres connections; PgBouncer
queues the excess instead of Postgres refusing it.

**Add the service:** canvas → **+ New → Docker Image** → `edoburu/pgbouncer:v1.26.0-p0`, name it `pgbouncer` (the name is
what `${{pgbouncer.*}}` references; same caveat as the bucket above). No public domain. Variables:

```
DATABASE_URL=${{Postgres.DATABASE_URL}}
AUTH_TYPE=scram-sha-256
POOL_MODE=transaction
LISTEN_ADDR=*
LISTEN_PORT=5432
MAX_CLIENT_CONN=500
DEFAULT_POOL_SIZE=20
RESERVE_POOL_SIZE=5
MAX_PREPARED_STATEMENTS=200
ADMIN_USERS=postgres
```

`LISTEN_ADDR=*` matters: Railway's private network is IPv6, and the image's default `0.0.0.0` listens on IPv4 only (the
same trap as `next start -H ::` below). Then set the app's `DATABASE_URL`, `DATABASE_DIRECT_URL` and `DB_POOL_MAX` as in
the table above, on the app service and on the voice agent service.

**Numbers** (docs/architecture/railway-10k-user-scale-scenario.md):

| Setting | Start at | Why |
| --- | --- | --- |
| `DB_POOL_MAX` (app, per replica) | 10 | Client connections into PgBouncer. 4 to 8 web replicas × 10 = 40 to 80. |
| `MAX_CLIENT_CONN` | 500 | Client connections PgBouncer accepts, all replicas and the agent together, with headroom. Cheap. |
| `DEFAULT_POOL_SIZE` | 20 | Postgres connections PgBouncer opens. This, not the replica count, is what Postgres sees. |
| `RESERVE_POOL_SIZE` | 5 | Extra connections for bursts once a client has waited 5 s. |
| Postgres `max_connections` | 100 (Railway default) | Must exceed `DEFAULT_POOL_SIZE + RESERVE_POOL_SIZE` + the direct users: Payload (3 per replica), the admin read pool (2 per replica), migrations. |

Raise `DEFAULT_POOL_SIZE` only while Postgres CPU has room; queueing in PgBouncer is cheaper than more backends.

**What bypasses it (`DATABASE_DIRECT_URL`):** transaction pooling cannot carry session state, so anything that needs a
session connects to Postgres directly:

- Migrations: `drizzle.config.ts` (`pnpm db:migrate`) and Payload's `payload migrate` (DDL, migration locks).
- Payload (`src/payload.config.ts`): it connects with `-c role=payload_cms`, a startup option PgBouncer refuses
  ("unsupported startup parameter in options: role").
- The admin read-only pool (`src/lib/db/read.ts`): `-c default_transaction_read_only=on`, same reason.

The app itself is safe behind it: `withTenant` keeps the tenant (`set_config(..., true)`) and role (`SET LOCAL ROLE`)
transaction-local, the records numbering trigger uses `pg_advisory_xact_lock` (released at commit), and nothing uses
LISTEN/NOTIFY, session `SET`, session advisory locks, temp tables, cursors or named prepared statements. Keep it that
way: new code that needs any of those must run inside one transaction or use the direct URL.

## Deploy settings

Kept in `railway.json` (config as code), so nothing has to be set in the dashboard:

- **Builder:** Railpack (detects pnpm from `packageManager`).
- **Pre-deploy:** `pnpm release` (Drizzle and Payload migrations through `DATABASE_DIRECT_URL`, then the seeds: models, positions, templates and starters, admin, then the [tenant isolation check](#tenant-isolation-check)). Every step skips what is already applied or present, so it is safe on every deploy, and a failure stops the deploy before traffic moves, so the previous deployment stays live. If a deploy ever leaves the database empty (an early production deploy recorded the pre-deploy command but never ran it), run `pnpm release` once from the service shell.
- **Start:** `pnpm start -H ::`.
- **Why `-H ::`:** Railway's private network and proxy are IPv6; `next start` binds `0.0.0.0` (IPv4 only) by default, which boots cleanly but answers every request with "Application failed to respond". `-H` is flag-only under `next start`; a `HOSTNAME` variable does not work.
- **Health check:** `/api/health`, which answers without touching the database.

### Baseline migration (2026-10-14)

The Drizzle chain `0000`-`0030` was squashed into one migration, `drizzle/0000_baseline.sql`: the generated DDL from
`src/lib/db/schema.ts` (including the unique `auth_users.tenant_id`) plus the hand-written grants, roles, functions and
triggers. The old data backfills were dropped, among them `0012`'s, which put every existing user on the demo tenant.
A database migrated with the old chain cannot take the baseline: `drizzle-kit migrate` sees it as new and its first
`CREATE TABLE` fails, which stops the pre-deploy before traffic moves. Reset the app's schemas first, then let
`pnpm release` build them again. Drop Drizzle's migration log and the app's tables, and recreate an empty `public`
(the baseline creates its tables there and does not create the schema itself):

```sql
DROP SCHEMA IF EXISTS drizzle CASCADE;
DROP SCHEMA public CASCADE;
CREATE SCHEMA public AUTHORIZATION pg_database_owner;
GRANT USAGE ON SCHEMA public TO PUBLIC;
```

- The last two lines give `public` the owner and access a new Postgres 15+ database starts with.
- Leave the `payload` schema alone. It holds the waitlist sign-ups, AI model prices, job positions and the admin accounts,
  none of which is tenant data, and the baseline works with it in place. The `app_user` and `payload_cms` roles are
  server-wide, so they survive too, and the baseline reuses them.
- The baseline recreates an empty `public.waitlist` (the old chain's state before Payload took the table over).
  Payload's waitlist migration already ran on this database, so it will not move it again. After the deploy, drop
  that empty table (`DROP TABLE public.waitlist;`).
- On a brand-new database none of this applies: `pnpm release` builds everything, `payload` included.

## Tenant isolation check

The last step of `pnpm release` is `pnpm db:check-isolation` (`scripts/check-isolation.ts`). It runs read-only through
`DATABASE_DIRECT_URL` (else `DATABASE_URL`) and exits non-zero, which fails the pre-deploy and keeps the previous
deployment live, when any of these holds:

| Check | Fails when |
| --- | --- |
| One user per tenant | any `auth_users.tenant_id` has more than one user. The tenant is the isolation boundary: users sharing one see each other's data. The old migration `0012` (before the baseline) once backfilled every existing user onto the demo tenant this way. |
| RLS enabled | a tenant-scoped table (every `public` table with a `tenant_id` column, plus any table with an `app.tenant_id` policy) has row-level security off. |
| Tenant policy | a tenant-scoped table has no policy for `app_user` that compares against `current_setting('app.tenant_id')`. |
| `app_user` role | `app_user` is missing, a superuser or `BYPASSRLS` (each ignores every policy). |
| Role switch | inside a transaction, `set_config('app.tenant_id', ..., true)` plus `set_config('role', 'app_user', true)` (what `withTenant` does) does not leave `current_user = app_user`. |

It prints only counts, booleans and table names, never row data. `auth_users`, `ai_usage_log`, `ai_usage_daily` and
`voice_conversations` carry `tenant_id` without RLS on purpose: auth, metering and the admin use them on the owner
connection, and the only read inside `withTenant` is the template author line, which selects the workspace user's own
`auth_users.name`. They are listed in `SYSTEM_TABLES` in the script. A new table with `tenant_id` must get a tenant
policy or be added there deliberately, or the deploy stops. The check does not inspect table privileges: `app_user`
keeps its blanket grant on these tables, so for them the code's own filters are the boundary.

**If it fails on a deploy:** read the `FAIL` lines in the pre-deploy log. A shared tenant needs each extra user moved
to a workspace of their own (or the data reset) before the deploy can go through; the check never changes data itself.
Run it by hand from the service shell with `pnpm db:check-isolation`.

The same check, and the tenant isolation test (`agent/tests/tenant-isolation.test.ts`), run on every pull request in
`.github/workflows/tests.yml` against a fresh, migrated `postgres:17`.

## Notes

- **Waitlist email (Resend).** Before setting `RESEND_API_KEY`, add `storelah.com` under Resend > Domains and create the DNS records it lists (SPF `TXT`/`MX` on the `send` subdomain and the DKIM `TXT`; a DMARC `TXT` such as `v=DMARC1; p=none;` helps delivery). Until the domain shows Verified, Resend refuses `team@storelah.com` as a sender (only `onboarding@resend.dev`, to the account owner's own address). The failure is stored on the row (Waitlist > "Last send error") and the signup is unaffected. Check with `pnpm email:preview --send-test`, which sends only to Resend's test inbox `delivered@resend.dev`. The email loads its images from the live site (`https://www.storelah.com/brand/storelah-wordmark-email@2x.png` and `/email/waitlist-hero@2x.jpg`), so those files must stay deployed.

- Audio is uploaded through the app's own API, so the bucket needs no CORS and stays private. When the mobile app uses presigned uploads, set bucket CORS for its origin.
- Do not keep `.env.production` next to a local `pnpm build && pnpm start`: Next loads it in production mode and it overrides `.env` with unresolved `${{...}}` references. Rename it or point those variables at local services first.
