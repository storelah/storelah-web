# Railway 10k User Scale Scenario

This note answers one concrete scale question:

- 10,000 total users
- 5 percent live at the same time
- 500 concurrent users
- 2 apps per user
- 10,000 max rows per app
- Railway deployment

Status markers (as of 2026-10-12, checked against the code): ✅ done · 🟡 partial · ⬜ not yet. See the changelog at the bottom.

## Short Answer

The system can be made capable of this scale, but not safely as a single Railway web container with the current default database pool.

The data model can hold the data. The main risks are connection pooling, concurrent dashboard query volume, JSONB analytics cost, background AI/capture throughput and operational database sizing.

## Scale Math

| Metric | Estimate |
| --- | ---: |
| Total users | 10,000 |
| Live users at 5 percent | 500 |
| Apps per user | 2 |
| Total apps | 20,000 |
| Max tables per app (hard limit) | 3 |
| Max rows per table (hard limit) | 10,000 |
| Max rows per app | 30,000 |
| Total possible records (every table full) | 600,000,000 |
| Planning case (10,000 rows per app) | 200,000,000 |

The hard limits (3 tables per app, 10 fields per table, 10,000 rows per table) are enforced by DB triggers, the app write paths and the AI build checks, so no app can grow past 30,000 rows. Real usage will sit far below the 600 million ceiling; most personal apps hold hundreds to low thousands of rows.

Postgres can store 200 million records with the right instance size, indexes, maintenance and backups. The harder problem is request latency under 500 concurrent users.

## Capability Verdict

| Layer | Current Readiness | Verdict |
| --- | --- | --- |
| Data model | Fixed schema, tenant-scoped rows, JSONB records | Good |
| Per-app 10k rows | Reasonable for current query model | Good |
| 200M total rows | Possible, but operationally serious | Conditional |
| 500 concurrent users | Not safe on one default web container | Needs replicas |
| Dashboard reads | Bounded but many component queries | Needs batching/rollups |
| Database connections | App pool is `DB_POOL_MAX` (default 10) per process, through PgBouncer | Pooling in place; Railway service to add |
| Capture/AI jobs | Long-running and provider-limited | Needs separate workers |
| Railway | Supports horizontal scaling and service replicas | Good platform fit |

Final verdict: achievable, but only after infrastructure scaling and query hardening.

## Railway Deployment Shape

| Need | Recommendation | Status |
| --- | --- | --- |
| Web replicas | Start with 3 to 5, scale toward 8 to 12 if traffic requires | ⬜ Railway setting, owner |
| Worker service | Separate capture, AI, imports and future rules from web | ⬜ capture still runs in the web process |
| PgBouncer | Add before increasing many replicas | ✅ code/config + docs (docker-compose, `docs/setup/railway.md`); Railway service to be added by owner |
| App DB pool | Modest per-replica pool when behind PgBouncer, enough for pages, API and capture jobs | ✅ `DB_POOL_MAX`, default 10 |
| Postgres | Use a larger Railway Postgres instance with enough RAM and CPU | ⬜ Railway setting, owner |
| Region | Keep web, Postgres, storage and workers in the same region | ⬜ Railway setting, owner |
| Read replica | Add later when dashboard reads dominate | ⬜ |
| Rollups | Add before large all-time dashboards become common | ⬜ |
| Rate limits | Add for imports, AI capture and automation rules | ⬜ |

## Connection Pooling

Current code (`src/lib/db/client.ts`) uses:

```ts
new Pool({ connectionString: env.databaseUrl(), max: env.dbPoolMax() }) // DB_POOL_MAX, default 10
```

`DATABASE_URL` points at PgBouncer (transaction mode); `DATABASE_DIRECT_URL` is kept for migrations, Payload and the read-only admin pool, which need session features PgBouncer rejects.

The old table, for reference: without PgBouncer, direct database connections grow with replica count (shown at the previous pool of 10).

| Web Replicas | App DB Pool | Possible Direct DB Connections |
| ---: | ---: | ---: |
| 1 | 10 | 10 |
| 3 | 10 | 30 |
| 5 | 10 | 50 |
| 8 | 10 | 80 |
| 10 | 10 | 100 |

That excludes read pools, workers, migrations, admin sessions, Payload and any local tools. Scaling replicas without a pooler can exhaust Postgres connections.

Recommended shape:

| Component | Suggested Starting Point |
| --- | --- |
| Web service | 4 to 8 replicas |
| Web DB pool | 3 to 6 per replica behind PgBouncer |
| Worker service | 2 to 6 replicas depending on capture/import volume |
| PgBouncer | 1 to 2 replicas initially |
| Postgres active server connections | Keep controlled with headroom |
| PgBouncer client connections | Absorb client concurrency and queue excess |

## Multi Containers vs Multi Thread Workers

| Option | Use For | Recommendation |
| --- | --- | --- |
| Multiple web containers | Pages and API requests | Yes |
| Multiple worker containers | Capture jobs, AI extraction, imports, future rules | Yes |
| Multi-threading inside Node | CPU-bound local work | Not the main need |
| Queue-based workers | Long-running and expensive work | Strong yes |
| Bigger single container | Temporary capacity bump | Less useful than replicas plus pooling |

This app is mostly I/O-bound: database queries, AI provider calls, storage, and network. Multi containers and separate workers matter more than Node worker threads.

## Estimated Latency At Target Scale

These are planning estimates, not guarantees. They assume:

- Same-region app, database and storage
- PgBouncer enabled
- 4 to 8 web replicas
- Tuned Postgres instance
- Reasonable dashboard size
- 10k rows per app
- No runaway imports or AI spikes

| Request Type | Healthy p50 | Healthy p95 | Notes |
| --- | ---: | ---: | --- |
| App list page | 80 to 200 ms | 250 to 600 ms | Mostly metadata |
| Open app structure | 100 to 250 ms | 300 to 800 ms | Apps, collections, fields, components |
| Table first page, date/seq sort | 100 to 300 ms | 400 to 900 ms | Uses indexes well |
| Table first page, arbitrary JSON sort | 250 to 800 ms | 1 to 3 s | Degrades with larger collections |
| Summary card, date period | 100 to 400 ms | 500 ms to 1.5 s | Depends on scanned rows |
| All-time chart over 10k rows | 300 ms to 1.5 s | 1.5 to 4 s | Rollups improve this |
| Dashboard with 8 cards | 500 ms to 2 s streamed | 2 to 5 s | Cards stream separately |
| Insert simple form record | 80 to 250 ms | 300 to 800 ms | Simple write path |
| Voice or AI capture | 3 to 10 s+ | 10 to 30 s+ | AI provider dominates |

Without PgBouncer and replicas:

| Setup | Likely Outcome |
| --- | --- |
| 1 web container, pool 10 | 5 to 30 s p95 or timeouts during spikes |
| 3 web containers, no PgBouncer | Better app concurrency, but risky DB connection growth |
| 5+ web containers, no PgBouncer | Connection limits become likely |
| 5 web containers, PgBouncer, tuned DB | Plausible 1 to 5 s p95 dashboard loads |

## Likely Bottleneck Order

At this scale, bottlenecks are likely to appear in this order:

1. Database connection pooling
2. Many dashboard component queries
3. All-time aggregates over JSONB
4. AI/capture worker throughput
5. Large imports or data spikes
6. Exact counts and arbitrary JSON field sorting

## Minimum Architecture Before This Scale

| Requirement | Needed? | Why | Status |
| --- | --- | --- | --- |
| PgBouncer | Yes | Prevent direct connection exhaustion | ✅ code/config; Railway service to be added by owner |
| 3 to 5 web replicas | Yes | Handle concurrent users | ⬜ Railway setting, owner |
| Separate worker service | Yes | Keep long AI/capture jobs away from page requests | ⬜ |
| Capture job concurrency tuning | Yes | Prevent backlog during spikes | 🟡 `CAPTURE_JOB_CONCURRENCY` knob exists (default 4); not tuned under load |
| Query/card timing logs | Yes | Identify slow cards and queries | ✅ per-card timing + `slow_card` log |
| Cached counts | Yes | Avoid exact `count(*)` everywhere | ✅ `collections.record_count` (unfiltered); filtered counts capped at 10k |
| Rollups for charts | Strongly recommended | Avoid expensive all-time scans | ⬜ |
| Hot-field indexes | Strongly recommended | Make popular filters and sorts cheap | ⬜ |
| Import queue | Required if bulk import exists | Prevent request timeouts and write spikes | ⬜ |
| Per-user/per-tenant rate limits | Yes | Protect shared infra | ⬜ |
| Database backups/PITR | Yes | Required for serious data volume | ⬜ Railway setting, owner |
| Load test before launch | Yes | Replace estimates with measured numbers | ⬜ |

## What To Improve First

| Priority | Work | Reason | Status |
| --- | --- | --- | --- |
| P0 | Add PgBouncer | Scaling replicas without it risks DB connections | ✅ code/config; Railway service to be added by owner |
| P0 | Split web and worker services | Keeps pages fast during capture/import spikes | ⬜ |
| P0 | Add per-card query timings | Need visibility before tuning | ✅ |
| P1 | Add cached or approximate counts | Tables should not repeatedly exact-count large datasets | ✅ |
| P1 | Add daily/monthly rollups | Keeps dashboards fast at 10k+ rows | ⬜ |
| P1 | Add hot-field indexes | Speeds popular filters and sorts | ⬜ |
| P1 | Add import queue | Handles app data spikes safely | ⬜ |
| P2 | Add read replica | Offload heavy dashboard/admin reads | ⬜ |
| P2 | Add first-class rules engine | Needed for IFTTT automation | ⬜ |

## Final Answer

For 10,000 users, 500 concurrent users, 2 apps each and 10,000 rows per app:

Yes, the system can reach this scale, but not as-is with one Railway web service and the default database pool.

The schema direction is good. The storage model is good. The 10k-row-per-app target is reasonable.

The required next work is:

1. ✅ PgBouncer (code/config done; Railway service to be added by owner)
2. ⬜ Multiple web replicas (Railway setting, owner)
3. ⬜ Separate background workers
4. ✅ Tuned database pool sizes (`DB_POOL_MAX`, default 10)
5. ✅ Cached counts
6. ⬜ Rollups for dashboards
7. ⬜ Hot-field indexes
8. ⬜ Rate limits and import queues
9. ⬜ Load testing on Railway

With those in place, expected normal interactions should land roughly around:

| Interaction | Approximate Healthy Latency |
| --- | ---: |
| Simple reads/writes | 100 to 800 ms |
| Normal dashboard load | 500 ms to 2 s streamed |
| Heavy dashboard p95 | 2 to 5 s |
| AI/capture workflows | 3 to 30 s depending on provider latency |

## Changelog — 2026-10-12

Completed:

- PgBouncer in transaction mode: `docker-compose.yml` service, `DATABASE_URL` (pooler) and `DATABASE_DIRECT_URL` (migrations, Payload, admin read pool), Railway steps in `docs/setup/railway.md`. The Railway service itself is still to be added by the owner.
- App pool tuned: `DB_POOL_MAX` (default 10), idle timeout 30s, connect timeout 15s.
- Cached counts: `collections.record_count`, kept by triggers (migration `0026_record_count`).
- Hard limits: 3 tables per app, 10 fields per table, 10,000 rows per table, enforced in DB triggers, the write paths (form, capture, restore, voice agent), schema editing and the AI build checks. Scale math updated to match.
- Per-card timing: every dashboard card load is timed (`card.<type>` in `/admin/costs`) and loads over `SLOW_CARD_MS` (default 300) write a `slow_card` log line.

Still open: web replicas, worker service, rollups, hot-field indexes, rate limits, import queue, backups/PITR, load testing.
