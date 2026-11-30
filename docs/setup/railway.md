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
| `storelah-web` | this repo (`.railway/railway.ts`) | public domains `storelah.com`, `www.storelah.com` |

The prefix in `${{sorted-pod.*}}` must be the bucket's name on the canvas, exactly. A reference to a name that does not exist resolves to an empty string without any error, so a renamed bucket shows up as empty `S3_*` values at runtime. Check with `railway variables` after any rename.

## Variables

Paste `.env.production.example` into the app service's **Variables → Raw Editor**, then fill in `DASHSCOPE_API_KEY` and `OPENROUTER_API_KEY` (required for voice captures, no fallback), and `TYPESAFE_AI_API_KEY` if used. Everything else is a reference variable or a fixed value. A filled-in local copy can live in `.env.production`, which is gitignored.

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
| `BETTER_AUTH_URL` | `http://localhost:3000` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` | The app's own origin; Google redirects back to `<it>/api/auth/callback/google`. Also the MCP issuer (`<it>/api/auth`) and resource (`<it>/mcp`): set it to the domain AI clients connect to, and the service must reach its own `<it>/api/auth/jwks` to verify tokens (docs/architecture/mcp.md). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | dev OAuth client | production OAuth client | Google Cloud Console > Credentials. Add the redirect URI above for each origin. Without them the public page loads but sign-in fails. |
| `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET` | unset | Services ID, client-secret JWT | Sign in with Apple for the iOS app (the app sends Apple's idToken; its audience is the bundle id `com.storelah.app`). Optional: unset, Apple sign-in is off. The secret is a JWT signed with the Apple key and expires within 6 months (the iOS sign-in never sends it, but the provider stays off without it): generate it with `pnpm auth:apple-secret` and rotate it before then, see [Apple client secret](#apple-client-secret). |
| `MOBILE_DEV_ORIGINS` | exact `exp://` URLs of dev builds | unset | Extra origins an Expo dev build may sign in from. Ignored in production. The app's own `storelah://` is always trusted. |
| `PRERELEASE_CODE` | 6 digits | 6 digits | Checked server-side only by `POST /api/prerelease/pass` (the landing page: hold the wordmark for 3 s; a signed-in user is admitted there at once, anyone else after Google sign-in). Every app page needs it. Must be exactly 6 digits. |
| `MCP_ALLOWED_ORIGINS` | unset | unset | Browser origins allowed to call `/mcp` besides the app's own; AI clients send none. `RATE_LIMIT_MCP_PER_MINUTE` (default 120) caps requests to `/mcp` per user; `RATE_LIMIT_REGISTER_PER_MINUTE` (default 10) caps AI client registrations per IP address, `RATE_LIMIT_CLIENT_DISCOVERY_PER_MINUTE` (default 10) authorize requests for client metadata URLs not seen before. |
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

- Migrations: `scripts/migrate.ts` (`pnpm db:migrate`, reads `DATABASE_DIRECT_URL` itself) and Payload's `payload migrate`
  (DDL, migration locks).
- Payload (`src/payload.config.ts`): it connects with `-c role=payload_cms`, a startup option PgBouncer refuses
  ("unsupported startup parameter in options: role").
- The admin read-only pool (`src/lib/db/read.ts`): `-c default_transaction_read_only=on`, same reason.

The app itself is safe behind it: `withTenant` keeps the tenant (`set_config(..., true)`) and role (`SET LOCAL ROLE`)
transaction-local, the records numbering trigger uses `pg_advisory_xact_lock` (released at commit), and nothing uses
LISTEN/NOTIFY, session `SET`, session advisory locks, temp tables, cursors or named prepared statements. Keep it that
way: new code that needs any of those must run inside one transaction or use the direct URL.

## Deploy settings

Kept in `.railway/railway.ts` (Railway's infrastructure as code, which replaced `railway.json` on 30 Nov 2026). Railway
does not read it during a deploy: the Railway CLI compares it with the service and applies the difference, and the
service keeps those settings. After changing it, from a checkout linked to the project (`railway link`, project
`storelah`, environment `production`, service `storelah-web`):

```bash
cd .railway && npm ci && cd ..   # Railway's TypeScript SDK, pinned in .railway/package.json (not a workspace package)
railway config plan              # read it: only the change you made should show
railway config apply             # Railway redeploys the service with the new settings
```

`railway config plan` with nothing changed says "already up to date". The file declares only `storelah-web`
(`export const partial = "storelah-web"`), so an apply cannot touch Postgres, PgBouncer or the bucket. Variables stay
in the dashboard (`variables: { managed: false }`). Run the CLI directly, not through a wrapper such as `perl` or
`timeout`: the SDK checks the CLI's version by running the program named in `$_` with `--version`.

What it sets:

- **Builder:** Railpack, stored on the service (the file cannot set it). Node from `engines` in `package.json` (24.x), pnpm from `packageManager` (an exact version Railpack can resolve).
- **Install:** `railpack.json` replaces Railpack's install step with its own generated commands plus `--filter storelah`, so the image gets the web app's dependencies only, not the Expo app's (`apps/mobile`). It lists each workspace `package.json` Railpack copies before installing: add a new workspace package there too, and check with `railpack plan .` that the only difference from the generated plan is the filter.
- **Pre-deploy:** `pnpm release`, in this order:
  1. `pnpm db:migrate` (`scripts/migrate.ts`, see [Migrations](#migrations)).
  2. `pnpm payload:migrate` (Payload's own schema, `src/payload/migrations`).
  3. The seeds: `models:seed`, `positions:seed`, `templates:seed` (templates and starters), `templates:upgrade` (apps
     set up from Expenses take its current revision's cards; `scripts/templates-upgrade.ts`), `admin:ensure`
     (`ADMIN_EMAILS`).
  4. The [tenant isolation check](#tenant-isolation-check).

  Every step skips what is already applied or present, so it is safe on every deploy, and a failure stops the deploy before traffic moves, so the previous deployment stays live. If a deploy ever leaves the database empty (an early production deploy recorded the pre-deploy command but never ran it), run `pnpm release` once against it from a local checkout (see
  [Running the database scripts against production](#running-the-database-scripts-against-production)).
- **Start:** `pnpm start -H ::`.
- **Why `-H ::`:** Railway's private network and proxy are IPv6; `next start` binds `0.0.0.0` (IPv4 only) by default, which boots cleanly but answers every request with "Application failed to respond". `-H` is flag-only under `next start`; a `HOSTNAME` variable does not work.
- **Health check:** `/api/health`, which answers without touching the database. Schema problems are caught earlier, by the pre-deploy: a deploy whose migrations or isolation check fail never takes traffic. (The service had no health check stored while `railway.json` was in use; the migration set it.)
- **Restart:** Railway's default, on failure, up to 10 times. The file does not set it.
- **Source:** GitHub `storelah/storelah-web`, branch `main`, deployed on every push without waiting for checks (`checkSuites: false`; GitHub Actions is often unavailable on this repo), one replica in `asia-southeast1-eqsg3a`, domains `storelah.com` and `www.storelah.com`.

## Migrations

`pnpm db:migrate` is `scripts/migrate.ts`, not a bare `drizzle-kit migrate`: drizzle-kit hides the database error behind its
spinner (a failed pre-deploy logged only `applying migrations... ELIFECYCLE Command failed with exit code 1`). The script
runs the same migrator (`drizzle-orm`), under an advisory lock, and on failure prints the Postgres error code, message and
object names (never row values). `pnpm db:migrate --dry-run` reports what it would do and writes nothing.

Drizzle runs every pending migration in **one transaction**, so locks taken by one migration are held until the last one
commits. Two consequences, both handled in the script:

- Each statement waits at most `DB_MIGRATE_LOCK_TIMEOUT` (default `10s`) for a lock. An `ALTER TABLE` queued behind a long
  transaction then fails the pre-deploy (the old deployment keeps serving; retry) instead of stalling every reader.
- So never put a `CREATE INDEX` on a large, busy table in a migration: it blocks writes to that table for the whole
  build and holds the batch's earlier locks until it ends. Build such an index with `CREATE INDEX CONCURRENTLY` outside
  the migrator, and check first that the planner will use it (under RLS a non-leakproof operator such as pg_trgm's `%`
  cannot use an index; that is why `0004_captures_transcript_trgm` only creates the extension).

**Order against running instances.** The pre-deploy migrates while the old deployment still serves, so a migration must
not break the code it replaces. Two to know:

- `0007_fields_description_nonempty` drops the default of `fields.description` and refuses an empty one. An instance from
  before it writes `""` for a column added without a context (the old `addField`), which the check refuses, so `0007`
  must run after the old instances have drained. The pre-deploy runs it while the previous deployment still serves: for
  the deploy that carries it, stop the previous deployment first (a short pause), or accept that a column added on an
  old instance between the pre-deploy and the switch fails (the person adds it again on the new one). Rows from before
  stay (NOT VALID) and are filled on use (`ensureFieldContexts`).
- `0008_captures_tenant_unsaved` is a partial index on `captures (tenant_id) WHERE status = 'needs_confirmation'` (the
  Unsaved count). Built inside the migrator: the table is small and the index holds only held captures. Planner use
  checked with `EXPLAIN` under `app_user` and RLS (a bitmap index scan on `captures_tenant_unsaved`).
- `templates:upgrade` gives apps set up from Expenses a newer revision's cards. The previous deployment serves them until
  the switch, so it must already know their blocks: deploy the code that adds a revision's blocks (Expenses revision 2:
  `sheet` and `tiles`, catalogue 2) before, or in an earlier deploy than, the release whose upgrade first moves apps onto
  it. Otherwise the old instances read the upgraded cards as not valid until traffic switches.

**How Drizzle decides what to run.** It reads only the newest row of `drizzle.__drizzle_migrations` and runs every journal
entry whose `when` is newer than that row's `created_at`. It never compares hashes or tags. So: never edit an applied
migration (the change never reaches a database that has it) and never give a new migration an older timestamp.

### Baseline (2026-10-14)

The chain `0000`-`0030` was squashed into one migration, `drizzle/0000_baseline.sql`: the generated DDL from
`src/lib/db/schema.ts` plus the hand-written grants, roles, functions and triggers. The old data backfills were dropped,
among them `0012`'s, which put every existing user on the demo tenant. The baseline is schema-equal to the old chain at
`0030_tenant_parent_checks` (checked with `pg_dump -s`, column order included); the one change the squash brought,
`UNIQUE (auth_users.tenant_id)`, is its own migration, `0001_auth_users_tenant_unique`.

A database migrated with the old chain (production) has `0030` as its newest row, older than the baseline, so Drizzle
alone would run the baseline and fail on its first `CREATE TABLE` (this is what stopped deploy `090b42a6`).
`scripts/migrate.ts` recognises that state and **adopts** the baseline: it records it as applied (one bookkeeping row,
the baseline's hash and `when`) without running it, then lets Drizzle run what follows (`0001`). It recognises:

| State | Recognised by | Action |
| --- | --- | --- |
| fresh | no bookkeeping rows, no `public.auth_users` | runs the baseline and everything after it |
| current | newest row at or after the baseline's `when` | runs what is newer |
| legacy | newest row is exactly `0030` (timestamp and hash) and `public.auth_users` exists | adopts the baseline, then runs what is newer |
| anything else | an old chain short of `0030`, tables without bookkeeping, foreign rows | stops before writing anything, with the reason |

Do **not** reset production to "make it take the baseline": the adoption needs no reset, and dropping the schemas
deletes every user's data.

**Shared tenants.** `0001` cannot be added while two users share a tenant (and they would see each other's data). The
migration step checks for that first and stops with the counts. The remedy is a data change, so it is a deliberate,
reviewed step, never part of a deploy:

```bash
pnpm db:split-shared-tenants                       # dry run: each shared tenant, its user ids, who stays
pnpm db:split-shared-tenants --keep=<user id>      # dry run, choosing who stays on a tenant
pnpm db:split-shared-tenants --apply [--keep=...]  # one transaction; re-counts before committing
```

It keeps one user per shared tenant (the earliest created, or `--keep`) with all of the tenant's data, and detaches the
others (`tenant_id = null`); each detached user gets a new, empty workspace on their next request. Rows carry a tenant,
not an owner, so the shared data cannot be split per user automatically: decide who keeps it first.

### Running the database scripts against production

Do not use the app's service shell for this. A failed pre-deploy never replaces the running image, so while a deploy is
blocked the live container is the *previous* release, which may not have these scripts at all (the `0635279` image has
no `scripts/migrate.ts`, `split-shared-tenants.ts` or `check-isolation.ts`). Production's Postgres has no public URL
(`DATABASE_DIRECT_URL` is `postgres.railway.internal`), so run the scripts from a local checkout of the commit you are
about to deploy, through an SSH tunnel:

```bash
railway connect Postgres --tunnel-only   # terminal 1: holds the tunnel open, prints the local host/port and credentials
```

```bash
# terminal 2, in a checkout of the branch being deployed; build the URL from what terminal 1 printed, keep it out of
# shell history and logs
export DATABASE_DIRECT_URL='postgres://<user>:<password>@127.0.0.1:<port>/<database>'
pnpm db:migrate --dry-run            # read-only (one advisory lock): legacy/current/fresh, what would run; stops if tenants are shared
pnpm db:check-isolation              # read-only
pnpm db:split-shared-tenants         # read-only dry run
pnpm db:split-shared-tenants --apply # WRITES: only as a deliberate, reviewed step
unset DATABASE_DIRECT_URL
```

Close the tunnel (Ctrl+C) when done. Only the read-only count, as SQL (for `railway connect Postgres`, which opens
`psql` through the same tunnel):

```sql
select count(*) from (select tenant_id from auth_users where tenant_id is not null group by tenant_id having count(*) > 1) s;
```

Do this **before merging** a change that adds a migration: a non-zero count means the first deploy will stop at
`db:migrate` until the shared tenants are split.

**Upgrade path in CI.** `.github/workflows/tests.yml` (`upgrade-path`) migrates a database with the base commit's
`drizzle/` (and with `0635279`, the last deploy before the squash), adds users, then runs this commit's `pnpm release`
twice. A migration change that cannot apply to a database in production's state fails the pull request.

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
`voice_conversations` carry `tenant_id` without RLS on purpose (owner connection only: auth, metering, admin); they are
listed in `SYSTEM_TABLES` in the script. A new table with `tenant_id` must get a tenant policy or be added there
deliberately, or the deploy stops.

**If it fails on a deploy:** read the `FAIL` lines in the pre-deploy log. A shared tenant needs each extra user moved
to a workspace of their own (`pnpm db:split-shared-tenants`, see [Migrations](#migrations)) before the deploy can go
through; the check never changes data itself. Run it by hand with `pnpm db:check-isolation` from a local checkout, through the tunnel described in
[Running the database scripts against production](#running-the-database-scripts-against-production).

The same check, and the tenant isolation test (`agent/tests/tenant-isolation.test.ts`), run on every pull request in
`.github/workflows/tests.yml`, against a fresh, migrated `postgres:17` and (as part of `pnpm release`) against one
upgraded from the base commit.

## Apple client secret

`APPLE_CLIENT_SECRET` is not a fixed secret but a JWT signed with the Sign in with Apple key (`.p8`), which Better Auth
sends to Apple's token endpoint. Apple refuses one that lives longer than 6 months, and nothing warns when it expires.

The iOS app's sign-in does not use it: the app sends Apple's idToken, which the server checks against Apple's public keys
(audience `com.storelah.app`), and an account confirming its own deletion signs in the same way. A malformed or expired
secret leaves Apple sign-in working. Only Apple's browser code flow and token refresh send the secret, and nothing in the
app uses either today. It must still be set, because the Apple provider is off unless `APPLE_CLIENT_ID` and
`APPLE_CLIENT_SECRET` are both set, and it is rotated on a schedule so that it is valid once a code flow or refresh uses it.

**Generate it** from a local checkout, with the `.p8` kept outside the repo (Apple lets you download it once; store it in
the password manager, never in Railway or git):

```bash
export APPLE_TEAM_ID=XXXXXXXXXX     # Apple Developer account, top right
export APPLE_KEY_ID=XXXXXXXXXX      # Certificates, IDs & Profiles > Keys, the Sign in with Apple key
export APPLE_CLIENT_ID=<Services ID> # the same value as APPLE_CLIENT_ID on Railway (Services ID, or the bundle id com.storelah.app)
pnpm auth:apple-secret ~/secure/AuthKey_XXXXXXXXXX.p8          # 180 days; --days N for less (at most 182)
```

`scripts/apple-secret.ts` signs ES256 with `node:crypto` (claims `iss` team id, `iat` now, `exp` now + 180 days, `aud`
`https://appleid.apple.com`, `sub` client id; header `kid` key id) and refuses a lifetime over 15777000 s. It prints the
JWT, its expiry and the reminder date to stdout and writes nothing to disk; keep the output out of shell history and logs.

**Check it** against Apple's token endpoint, which authenticates the client before it looks at the code. Signing in with
Apple in the iOS app does not test the secret.

```bash
read -rs APPLE_CLIENT_SECRET && export APPLE_CLIENT_SECRET   # paste the JWT; read -s keeps it out of shell history
curl -s https://appleid.apple.com/auth/token -d client_id="$APPLE_CLIENT_ID" \
  -d client_secret="$APPLE_CLIENT_SECRET" -d grant_type=authorization_code -d code=check
```

`{"error":"invalid_grant"}` means Apple accepted the secret and refused only the dummy code. `{"error":"invalid_client"}`
means the secret, its key or its client id is wrong.

**Rotate it:** paste the JWT into `APPLE_CLIENT_SECRET` on `storelah-web` (each environment that has Apple sign-in on)
and redeploy. Then put a **calendar reminder at 5 months** (the script prints the date)
so the next rotation happens a month before expiry. A rotated `.p8` key (revoked in the Apple account) needs a new
secret at once, signed with the new key and its `APPLE_KEY_ID`.

## Voice agent

There is no voice agent service yet, and no LiveKit server: `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`
are unset on `storelah-web`, so `POST /api/livekit/token` answers 503 "Voice conversations are not available yet."
(typed and voice captures do not use LiveKit and are unaffected).

To add it, see `agent/README.md` (Deploying on Railway): declare it in `.railway/railway.ts` beside `storelah-web` (build
`pnpm agent:download-files`, start `pnpm agent:start`, no pre-deploy, no health check) and apply. New Railway services
cannot read a `railway.json`, so the old `agent/railway.json` was removed.

## Notes

- **Waitlist email (Resend).** Before setting `RESEND_API_KEY`, add `storelah.com` under Resend > Domains and create the DNS records it lists (SPF `TXT`/`MX` on the `send` subdomain and the DKIM `TXT`; a DMARC `TXT` such as `v=DMARC1; p=none;` helps delivery). Until the domain shows Verified, Resend refuses `team@storelah.com` as a sender (only `onboarding@resend.dev`, to the account owner's own address). The failure is stored on the row (Waitlist > "Last send error") and the signup is unaffected. Check with `pnpm email:preview --send-test`, which sends only to Resend's test inbox `delivered@resend.dev`. The email loads its images from the live site (`https://www.storelah.com/brand/storelah-wordmark-email@2x.png` and `/email/waitlist-hero@2x.jpg`), so those files must stay deployed.

- Audio is uploaded through the app's own API, so the bucket needs no CORS and stays private. When the mobile app uses presigned uploads, set bucket CORS for its origin.
- Do not keep `.env.production` next to a local `pnpm build && pnpm start`: Next loads it in production mode and it overrides `.env` with unresolved `${{...}}` references. Rename it or point those variables at local services first.
