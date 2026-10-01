# ADR-001: Schema as data, single shared Postgres with RLS

Status: accepted (2026-09-30, restated 2026-10-01).

Decision: one Postgres schema for all tenants; user tables, fields and UI components are rows; record values live in JSONB keyed by stable field keys; every table has `tenant_id` and an RLS policy; the app runs as a non-superuser role inside a tenant-scoped transaction.

Why: adding a field must be an insert, not a migration; every mini-app must render through one shell; tenant isolation must be enforced by the database, not by remembering a WHERE clause.

Consequences: typed constraints live in the application validator derived from field rows; aggregations start in application code and can move to SQL over the GIN index; per-tenant physical isolation is not available (acceptable for this product).
