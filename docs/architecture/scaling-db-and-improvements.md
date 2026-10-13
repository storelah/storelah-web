# Scaling, Database Scaling and Improvement Engine

This note summarizes the current architecture diagnosis for the dynamic mini-app system. It focuses on scaling, database scaling, current improvement areas, and the future rules / automation engine.

The short answer: the current direction is good. The app is built around schema as data, not generated database tables. Users can create many apps, each app can have multiple user-defined tables, fields and plug-and-play component instances. The system is healthy for many small personal apps and hundreds to low-thousands of rows per table. It needs rollups, hot-field indexes, query batching and a first-class rules engine before it should be treated as a high-volume automation platform.

Status markers (as of 2026-10-12, checked against the code): ✅ done · 🟡 partial · ⬜ not yet. See the changelog at the bottom.

## Current Dynamic Model

| Concept | Current Implementation | Scaling Impact |
| --- | --- | --- |
| Mini-app | One row in `apps` | Cheap to create many apps per user |
| User table | One row in `collections` | No per-app migrations needed |
| User field | One row in `fields` | Columns are dynamic metadata |
| User record | One row in `records`, values in JSONB `data` | Flexible, but JSONB queries need care at scale |
| UI component | One row in `components`, with `type`, `version`, `config` | Users can create many configured instances |
| Component types | One module per type (`src/lib/registry/types/<type>.ts`) plus one view (`src/components/renderer/views/<type>.tsx`) | Safe, easy to extend, but not a fully external plugin platform |
| Tenant isolation | `tenant_id` plus Postgres RLS via `withTenant()` | Strong baseline isolation |

The model is dynamic at the app, table, field and component-instance level. It is not fully dynamic at the component-type level, but adding a brand-new component type is now one module file plus one view file: the registry, renderer dispatch, layout, lints and builder lists are derived from the module (see `docs/architecture/component-registry.md`, "Adding a component type").

## Scaling Summary

| Scale Question | Current Answer | Confidence |
| --- | --- | --- |
| Can a user create multiple apps? | Yes | High |
| Can each app have multiple components? | Yes | High |
| Is app creation cheap? | Yes, it inserts metadata rows, no DDL | High |
| Is record storage per user? | Effectively yes, through tenant/workspace scoping | High |
| Is it good for hundreds of rows? | Yes | High |
| Is it good for thousands of rows? | Usually yes, if dashboards are reasonable | Medium-high |
| Is it good for 100k+ rows per table? | Possible, but not with current all-time JSONB analytics patterns | Medium |
| Is it ready for IFTTT-style automation? | Directionally yes, but needs a first-class rules module | Medium |
| Is it ready for 10,000 active users at once? | Not without pool, worker and query scaling work | Low-medium |

## Approximate Capacity Ranges

These numbers are estimates from reading the code, not load-test results. Actual performance depends on Postgres size, CPU, RAM, indexes, connection pooler, app replicas, database region, network latency and dashboard composition.

| Rows Per Collection | Expected Behavior | Notes |
| ---: | --- | --- |
| 0 to 1,000 | Excellent | Tables, recent views, simple charts and summaries should feel fast |
| 1,000 to 10,000 | Good | Date-scoped and paginated reads should remain healthy |
| 10,000 to 50,000 | Acceptable with care | All-time aggregates and JSONB field sorting may become noticeable |
| 50,000 to 250,000 | Deterioration likely | Add rollups, hot-field indexes, cached counts and query batching |
| 250,000 to 1,000,000 | Storage possible, UX needs help | Recent indexed tables can work; analytics need summaries |
| 1,000,000+ | Not ideal with current JSONB-only query model | Needs serious database design for hot paths |

Practical current target:

| Unit | Comfortable Range Before Optimization |
| --- | ---: |
| Apps per user | 10 to 50 |
| Collections per app | 1 to 3 (hard limit 3) |
| Fields per collection | Up to 10 (hard limit 10) |
| Components per app | 5 to 20 |
| Rows per collection | 1,000 to 10,000 (hard limit 10,000) |
| Rows per app across collections | Up to 30,000 (3 tables × 10,000) |

The three hard limits live in `src/lib/limits.ts` and are enforced in the DB (triggers in migration `0026_record_count`), in the app write paths and in the AI build checks. Apps made before the limits keep their data but cannot grow past them.

## 10,000 User Scenarios

| Scenario | Example | Expected Result |
| --- | --- | --- |
| 10,000 registered users, 100 active at once | 1 percent active concurrency, each opens an 8-card dashboard | Likely okay with enough app replicas and careful DB pooling |
| 10,000 users, 1 app each, 1,000 rows each | About 10 million records | Postgres can store this; app UX stays good if per-app data is small |
| 10,000 users, 10 apps each, 1,000 rows each | About 100 million records | Possible, but database operations, backups, indexes and query tuning become serious |
| 1,000 users open dashboards at the same time | 8 cards each means roughly 8,000 component queries | Current pool settings will queue hard unless scaled and pooled |
| One app spikes to 100,000 rows | Import, automation flood or high-volume capture | Storage okay; all-time dashboards and counts likely slow without rollups |
| 10,000 users submit 1 record per minute | About 167 writes per second | Simple inserts may be possible; AI ingestion and background jobs become bottlenecks |
| 10,000 users submit 1 record per second | 10,000 writes per second | Not okay with current architecture; needs queues, batching, rate limits and infra scaling |

## Database Scaling

### What Works Today

| DB Feature | Current State | Why It Helps |
| --- | --- | --- |
| Fixed physical schema | Apps do not create new SQL tables | Avoids migration explosion |
| `tenant_id` on product tables | Main app data is tenant-scoped | Keeps user data isolated |
| RLS through `app_user` | `withTenant()` sets tenant and role per transaction | Database enforces isolation |
| `records_collection_occurred` index | `(collection_id, occurred_at, seq)` | Good for date views and period filters |
| `records_collection_seq` index | `(collection_id, seq)` | Good for newest-first table pagination |
| JSONB GIN index | On `records.data` (`records_data_gin`, still present) | Helps containment (`@>`) queries only; current filters and sorts use `->>` extraction, so no current query uses it. Candidate to drop or replace with hot-field indexes |
| Bounded component outputs | Tables, lists, charts and custom rows are capped | Keeps payloads and rendering bounded |

### What Starts Hurting

| Pressure Point | Why It Hurts | When It Matters |
| --- | --- | --- |
| Arbitrary JSONB sorting | Sorting extracted JSON values cannot rely on the main date/seq indexes | Deep pages and large collections |
| All-time chart aggregates | Output is capped, but input scan can still be large | 10k+ to 50k+ rows per collection |
| Exact `count(*)` | Counts can scan many matching rows (unfiltered table counts now read `record_count`; filtered counts are exact but capped at 10k) | Filtered views on large tables |
| Many components | Each card may run its own query or transaction | Large dashboards or high concurrency |
| Field removal | Removing a field strips JSON keys from records | Large collections |
| Pool `DB_POOL_MAX` per process (default 10, through PgBouncer) | Concurrent dashboard cards can still queue for DB connections | Many users or many app replicas |
| Per-process schema cache | Other replicas may see stale schema until TTL expires | Multi-replica deployment |

## Current Improvements Engine

This is the current set of things to improve before or during scale-up.

| Priority | Improvement | What To Do | Why | Status |
| --- | --- | --- | --- | --- |
| P0 | Load testing | Run realistic dashboard, ingest and import benchmarks | Replace estimates with measured limits | ⬜ |
| P0 | Database pool strategy | Add PgBouncer or carefully tune pool sizes per replica | Avoid connection exhaustion | ✅ PgBouncer + `DB_POOL_MAX`; Railway service to be added by owner |
| P0 | Slow query visibility | Log per-component query timing and dashboard card latency | Find the first real bottlenecks | ✅ `src/lib/usage/card-timing.ts` |
| P1 | Query batching | Batch compatible component reads by collection/page | Reduce round trips | ⬜ |
| P1 | Cached/approximate counts | Avoid exact `count(*)` on every table render | Keep data pages fast | ✅ `record_count` |
| P1 | Rollups | Add daily/monthly aggregate tables for common chart metrics | Avoid large all-time scans | ⬜ |
| P1 | Hot-field indexes | Add expression/generated indexes for heavily filtered fields | Make popular filters cheap | ⬜ |
| P1 | Background field cleanup | Soft-delete fields first, clean records later | Avoid blocking updates | ⬜ (10 fields × 10k rows caps the work) |
| P1 | Explicit tenant checks | Add parent checks and tenant-aware constraints where practical | Harden isolation beyond RLS | ⬜ |
| P2 | Component module interface | Co-locate schema, loader, renderer, layout and dependency metadata | Make new components easier | ✅ `src/lib/registry/module.ts` |
| P2 | Import pipeline | Queue batch imports with progress and backpressure | Handle app data spikes safely | ⬜ |
| P2 | Read replica | Move heavy dashboards/admin reports to read replica | Protect write path | ⬜ |
| P2 | Materialized summaries | Precompute expensive dashboards | Keep high-row apps responsive | ⬜ |

## Current Improvement Table

| Area | Current State | Improvement | Benefit | Status |
| --- | --- | --- | --- | --- |
| Scaling | Good for small personal apps | Define soft product limits for apps, components and rows | Prevent accidental overload | ✅ now hard limits: 3 tables/app, 10 fields/table, 10k rows/table (DB + app + AI); page budget caps cards per collection |
| DB scaling | Flexible JSONB model | Add indexes/rollups for hot fields and charts | Preserves speed as data grows | ⬜ |
| Component architecture | Registry is safe but spread out | Deepen the component interface | Easier feature development | ✅ one module + one view per type |
| Rules / automation | Display conditions exist only in custom views | Build first-class rule engine | Enables IFTTT workflows | ⬜ IFTTT engine not started (component config rules are explicit now, `src/lib/registry/rules.ts`) |
| Query cost | Each card fetches what it draws | Batch and cache where possible | Lower latency and DB pressure | ⬜ |
| Counts | Exact counts shown in tables | Cache or approximate counts | Faster large tables | ✅ |
| Large imports | No dedicated import path | Queue batch inserts with progress | Safer spikes | ⬜ |
| Field removal | Updates records immediately | Soft delete plus background cleanup | Avoids blocking user requests | ⬜ |
| Multi-replica | Cache invalidation is per-process | Add schema version or Postgres notification | More consistent behavior | ⬜ |
| Observability | Some usage and latency tracking exists | Add query/card-level metrics | Faster diagnosis | ✅ card-level timing; per-query timing inside a card not split out |

## Future Rules Engine

The future IFTTT-style feature should be separate from components. Components display data. Rules react to data.

Recommended tables:

| Table | Purpose |
| --- | --- |
| `rules` | Tenant/app/collection ownership, name, enabled flag, trigger type |
| `rule_versions` | Immutable JSON condition/action spec |
| `rule_runs` | Audit log: matched, skipped, failed, action result, latency |
| `rule_actions` | Optional table if actions become complex or reusable |

Recommended condition shape:

```json
{
  "op": "and",
  "conditions": [
    { "field": "amount", "cmp": "gte", "value": 100 },
    {
      "op": "or",
      "conditions": [
        { "field": "category", "cmp": "eq", "value": "food" },
        { "field": "category", "cmp": "eq", "value": "transport" }
      ]
    }
  ]
}
```

First version:

| Feature | Recommendation |
| --- | --- |
| Trigger | After record insert or update |
| Evaluation | Application code, immediately after write or in a small queue |
| Conditions | `and`, `or`, `not`, `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `contains`, `is_empty`, `not_empty` |
| Actions | Start with safe actions: tag/update field, create record, notify inside app |
| Safety | Idempotency key per rule run |
| Debugging | Dry-run preview and `rule_runs` audit trail |
| Limits | Max rules per collection, max condition depth, max actions per rule |

Later version:

| Future Need | Add |
| --- | --- |
| High-volume automation | Worker queue |
| External integrations | Webhook/action permissions |
| Faster matching | Compiled SQL predicates or hot-field indexes |
| Cross-app rules | Explicit permission and ownership checks |
| User trust | Rule simulation before enabling |

## Deterioration Signals

Watch for these symptoms:

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| Dashboard cards stream slowly one by one | Too many component queries or pool queueing | Query batching, bigger pool, PgBouncer |
| Tables are fast at first but slow on deep pages | Offset pagination on arbitrary field sort | Cursor pagination or indexed sort fields |
| Charts slow on large apps | Aggregate scanning many JSONB records | Rollups/materialized summaries |
| Filters slow | JSONB extraction without useful index | Expression/generated indexes for hot filters |
| Field deletion hangs | Updating many records in one request | Soft-delete field and background cleanup |
| Ingest delays during spikes | Capture queue concurrency or AI rate limits | Raise worker concurrency, queue, rate-limit |
| Connection errors | Replicas multiplied by pool size exceed DB max connections | PgBouncer and pool tuning |

## Recommended Roadmap

| Phase | Goal | Work | Status |
| --- | --- | --- | --- |
| 1 | Measure | Add query/card timings and run load tests | 🟡 card timings done; load tests not yet |
| 2 | Protect | Add product soft limits, slow-card warnings and pool strategy | ✅ hard limits, `slow_card` log, PgBouncer + `DB_POOL_MAX` |
| 3 | Optimize common reads | Cached counts, query batching, hot-field indexes | 🟡 cached counts done; batching and indexes not yet |
| 4 | Optimize analytics | Daily/monthly rollups and materialized summaries | ⬜ |
| 5 | Build rules | Add first-class rules engine with condition AST and audit logs | ⬜ |
| 6 | Handle spikes | Add import queue and worker separation | ⬜ |
| 7 | Hard-scale | Read replica, PgBouncer, background jobs, per-tenant quotas | 🟡 PgBouncer done (Railway service by owner); the rest not yet |

## Bottom Line

The current foundation is strong. It is the right architecture for dynamic user-created apps because the hard parts are stored as validated data, not generated code or generated database tables.

The main scaling limit is not app creation. The main scaling limit is query cost over growing JSONB records, especially all-time dashboards, arbitrary field sorts, exact counts and many simultaneous component queries.

The next major product architecture should be:

1. 🟡 Database scaling improvements: pooler ✅, metrics ✅, cached counts ✅, hot-field indexes ⬜, rollups ⬜.
2. ✅ Component architecture improvements: a deeper component module interface.
3. ⬜ A separate rules engine: validated condition/action specs with run logs and idempotency.

## Changelog — 2026-10-12

Completed:

- PgBouncer (transaction mode) in `docker-compose.yml`, with `DATABASE_URL` through the pooler and `DATABASE_DIRECT_URL` for migrations, Payload and the admin read pool. Railway steps in `docs/setup/railway.md`; the Railway service is still to be added by the owner.
- Pool tuning: `DB_POOL_MAX` (default 10, shared by pages, API and capture jobs) instead of a fixed `max: 10`.
- Slow query visibility: per-card timing (`src/lib/usage/card-timing.ts`), shown as `card.<type>` in `/admin/costs`, with a `slow_card` log line over `SLOW_CARD_MS` (default 300).
- Cached counts: `collections.record_count`, kept by triggers (migration `0026_record_count`).
- Product limits, now hard: 3 tables per app, 10 fields per table, 10,000 rows per table (`src/lib/limits.ts`), enforced in DB triggers, write paths, schema editing and AI build checks.
- Component module interface: `src/lib/registry/module.ts`, one spec file per type in `src/lib/registry/types/` and one view per type in `src/components/renderer/views/`; registry, renderer dispatch, builder lists and lints derive from it.
- Explicit component rule checks: `src/lib/registry/rules.ts` (collection, component and page rules, including page budgets).

Still open: load testing, query batching, rollups, hot-field indexes, background field cleanup, explicit tenant checks, import pipeline, read replica, materialized summaries, rate limits, worker separation, multi-replica schema cache invalidation, backups/PITR, IFTTT rules engine.
