# To do for scaling

What to change or check before Storelah runs on more than one Railway replica, or past roughly 10,000 users.
Ordered by when it starts to matter. Numbers are estimates from reading the code (2026-10-07), not from a load test.

## How the app runs today

- One Railway service runs `next start`: a single Node.js process serving the pages, the 27 route handlers in
  `src/app/api`, Payload CMS, and the background capture queue. One Node process uses about one CPU core, so a
  bigger machine helps little; more replicas do.
- The voice agent (`agent/`) is a separate Node service and scales on its own.
- Postgres and MinIO each run as one Railway service.
- The backend logic lives in `src/lib`, not inside Next, so a separate API server later would mostly mean moving
  the thin route files.

## Before adding a second replica

- [x] Move migrations and seeding out of `startCommand` in `railway.json` and into Railway's pre-deploy command.
      Otherwise every replica runs `db:migrate`, `payload:migrate` and both seeds at the same moment.
      Done: `preDeployCommand` runs `pnpm release` (migrations, seeds, `admin:ensure`); `startCommand` is
      `pnpm start -H ::`.
- [ ] Write migrations so the previous version still works on the new schema: the old deployment keeps serving
      while the pre-deploy step migrates. Add columns first, ship the code that uses them, drop old ones a deploy later.
- [ ] Keep `(replicas × (pool max 10 + read pool 3))` below Postgres `max_connections` (about 100 on Railway's
      default Postgres). See `src/lib/db/client.ts` and `src/lib/db/read.ts`.
- [ ] Schema cache is per process (`src/lib/ingest/schema-cache.ts`). After a user edits an app's columns, other
      replicas may file entries against the old columns for up to `CAPTURE_SCHEMA_CACHE_MS`. Keep that TTL short,
      or move the invalidation signal into Postgres (a version column, or `LISTEN/NOTIFY`).
- [ ] `AGENT_TTS_CACHE_DIR` is local disk: each agent replica keeps its own cache. Fine, but it does not survive a
      redeploy unless it is on a Railway volume.
- [x] Capture jobs are safe across replicas: claiming is a guarded `UPDATE` on `attempts` (`src/lib/ingest/jobs.ts`),
      so two sweeps never start the same attempt. Every replica runs the sweep every 60 s, which is harmless.
- [x] Logins are stored in Postgres (better-auth), audio in MinIO: nothing is tied to one process.

## First limits to raise (one replica, ~10,000 users)

- [ ] `CAPTURE_JOB_CONCURRENCY` (default 4, `src/lib/ingest/jobs.ts`). At 3 to 6 s per entry that is about 1 entry
      a second. A peak hour for 10,000 users (about 2,250 entries) sits close to it. Set 16 to 32: the work is
      waiting on AI services, not CPU. Entries are never lost when the queue is full, they only file later.
- [ ] Database pool `max: 10` in `src/lib/db/client.ts`. Raise to 20 to 30 once pages with many components start
      queueing for connections.
- [ ] AI provider rate limits become the real ceiling once the queue is raised. Check the requests-per-minute limit
      on each key: DashScope (Qwen), OpenRouter (Microsoft transcription), TypeSafe (Jev).
- [ ] Usage log buffer (`src/lib/usage/queue.ts`) holds up to 5,000 rows in memory and drops the oldest when full.
      A crash loses what is unflushed. Acceptable for analytics, not for billing.

## When Postgres connections run out

- [ ] Add a connection pooler (PgBouncer as its own Railway service) in transaction mode.
- [ ] Check RLS still works through it: `withTenant()` sets the tenant inside each transaction, which transaction
      pooling keeps.
- [ ] The read pool sets `default_transaction_read_only` as a startup option
      (`options: "-c ..."` in `src/lib/db/read.ts`). PgBouncer in transaction mode does not pass startup options.
      Set it per transaction instead (`SET TRANSACTION READ ONLY`) or use a read replica's own URL.

## Later

- [ ] Run `pnpm capture:bench` against a staging copy to replace these estimates with measured numbers.
- [ ] Postgres: automated backups and point-in-time restore on, and a read replica once dashboards and charts
      dominate the load.
- [ ] MinIO is a single instance holding every recording. Plan backups, or move audio to managed S3-compatible
      storage when it grows.
- [ ] Split the capture queue into its own worker service (`CAPTURE_JOBS_DISABLED` on the web service) so a burst of
      voice entries cannot slow page loads.
- [ ] LiveKit (`infra/livekit.yaml`) and the voice agent: scale by the number of simultaneous voice sessions, not by
      users.
- [ ] Long AI requests (`apps/generate`, `build`, `views/design`: `maxDuration = 300`) hold a connection for minutes.
      Make sure Railway's proxy timeout and graceful shutdown allow it, or move them to background jobs like capture.
- [ ] Keep the Singapore region for app, database and storage together: cross-region hops add latency to every query.
