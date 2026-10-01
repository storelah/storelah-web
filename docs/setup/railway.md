# Deploying on Railway

`docker-compose.yml` is local only; Railway never reads it. A deployed environment replaces its services:

| `docker-compose.yml` service | On Railway |
| --- | --- |
| `postgres` | Railway Postgres service, on a volume |
| `minio` + `minio-init` | Railway Bucket (the bucket exists on creation; no init step) |

## Services

One Railway project, Singapore region, three services:

| Service | What | Reached by the app at |
| --- | --- | --- |
| `Postgres` | Railway Postgres template | `postgres.railway.internal` (private network, `${{Postgres.DATABASE_URL}}`) |
| `sorted-pod` | Railway Bucket | the bucket's `ENDPOINT` (HTTPS, server-to-server; `${{sorted-pod.*}}`) |
| `storelah` | this repo | public `*.up.railway.app` domain |

The prefix in `${{sorted-pod.*}}` must be the bucket's name on the canvas, exactly. A reference to a name that does not exist resolves to an empty string without any error, so a renamed bucket shows up as empty `S3_*` values at runtime. Check with `railway variables` after any rename.

## Variables

Paste `.env.production.example` into the app service's **Variables → Raw Editor**, then replace `DASHSCOPE_API_KEY` (and `TYPESAFE_API_KEY` if used). Everything else is a reference variable or a fixed value. A filled-in local copy can live in `.env.production`, which is gitignored.

Only these differ from `.env.example`:

| Variable | Local | Railway | Why |
| --- | --- | --- | --- |
| `DATABASE_URL` | Postgres on `5434` | `${{Postgres.DATABASE_URL}}` | Private network URL. Keep it a reference so each environment uses its own database. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | MinIO | `${{sorted-pod.ENDPOINT}}`, `.REGION`, `.BUCKET` | Each environment writes to its own bucket. |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | `minioadmin` | `${{sorted-pod.ACCESS_KEY_ID}}`, `.SECRET_ACCESS_KEY` | |
| `S3_FORCE_PATH_STYLE` | `true` | `false` | MinIO speaks only path-style; Railway Buckets address the bucket by subdomain. |
| `S3_PUBLIC_ENDPOINT` | MinIO URL | unset | Defaults to `S3_ENDPOINT`, which is already public HTTPS. Only presigned uploads (future mobile app) use it. |
| `PORT` | unset | unset | Railway injects it; `next start` reads it. |
| `BETTER_AUTH_SECRET` | local value | fresh `openssl rand -hex 32` | Signs session cookies. Never shared between environments. |
| `BETTER_AUTH_URL` | `http://localhost:3000` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` | The app's own origin; Google redirects back to `<it>/api/auth/callback/google`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | dev OAuth client | production OAuth client | Google Cloud Console > Credentials. Add the redirect URI above for each origin. Without them the public page loads but sign-in fails. |
| `PRERELEASE_CODE` | the code | the code | Checked server-side by `POST /api/prerelease` after Google sign-in. |

## Deploy settings

Kept in `railway.json` (config as code), so nothing has to be set in the dashboard:

- **Builder:** Railpack (detects pnpm from `packageManager`).
- **Start:** `pnpm db:migrate && pnpm db:seed && pnpm start -H ::`. Drizzle skips migrations already applied, and the seed only inserts the demo tenant if it is missing, so both are safe on every boot. A failure stops the container before it serves traffic, so the health check keeps the previous deployment live. Migrating here rather than in `deploy.preDeployCommand`: the first production deploy recorded the pre-deploy command from this file but never ran it, leaving the database empty.
- **Why `-H ::`:** Railway's private network and proxy are IPv6; `next start` binds `0.0.0.0` (IPv4 only) by default, which boots cleanly but answers every request with "Application failed to respond". `-H` is flag-only under `next start`; a `HOSTNAME` variable does not work.
- **Health check:** `/api/health`, which answers without touching the database.

## Notes

- Audio is uploaded through the app's own API, so the bucket needs no CORS and stays private. When the mobile app uses presigned uploads, set bucket CORS for its origin.
- Do not keep `.env.production` next to a local `pnpm build && pnpm start`: Next loads it in production mode and it overrides `.env` with unresolved `${{...}}` references. Rename it or point those variables at local services first.
