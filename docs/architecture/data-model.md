# Data model: schema as data

The platform has one physical schema. A user's mini-app never creates tables or columns.

```
tenants ─┬─ apps ─┬─ collections ─┬─ fields
         │        │               └─ records (data JSONB keyed by field.key)
         │        └─ components (registry type + version + config JSONB)
         └─ captures (audit + confirmation queue)
```

## Tables

| Table | Row means | Key columns |
| --- | --- | --- |
| `tenants` | a customer account (org id once auth exists) | `id`, `name` |
| `apps` | a mini-app | `tenant_id`, `slug` (unique per tenant), `name`, `description`, `prompt` (original request) |
| `collections` | a user-defined table | `app_id`, `key` (stable, unique per app), `label` (cosmetic), `description` (one sentence the decision model reads), `position` |
| `fields` | a column of a collection | `collection_id`, `key` (stable, unique per collection), `label`, `type`, `required`, `options` JSONB, `description` (hint for the extraction model), `position` |
| `records` | one entry | `collection_id`, `data` JSONB `{ [field.key]: value }`, `source` (form, voice, text), timestamps; GIN index `jsonb_path_ops` on `data` |
| `components` | one UI block on the app page | `app_id`, `type`, `version`, `title`, `config` JSONB, `position` |
| `captures` | one ingestion attempt | `kind`, `media_key` (S3), `transcript`, `decision` JSONB, `extraction` JSONB, `entries` JSONB (one row per item), `confidence`, `status`, `collection_id`, `record_ids`, `error`, `timings` JSONB |

Field types: `text`, `number`, `currency`, `date`, `datetime`, `boolean`, `select`. Options: `choices[{value,label,description}]` for select (value is stable, label cosmetic), `unit`, `currency` (ISO 4217), `defaultNow` for date fields.

## Why rows, not DDL

- Adding a field is an INSERT into `fields`; no migration, no lock, no per-user schema drift.
- Every app is rendered by the same shell from the same seven tables, so one query path, one validator, one RLS model.
- Records store values by field key, so renaming a label never touches data. Removing a field is a soft operation: the key stays in old records and is ignored by the renderer (`validateRecord` strips unknown keys only on write).
- Cross-record queries use JSONB operators (`data @> '{"category":"food"}'`, `data->>'amount'`) backed by the GIN index. Aggregations for charts run in application code today (`src/lib/aggregate.ts`) and can move to SQL with the same index later.

## Should a user table be a table or rows?

Rows. A per-user physical table would need DDL at runtime, per-table RLS, per-table migrations and would break the single shell renderer. The cost of rows is that typed constraints live in the application validator instead of the database; that validator (`recordSchemaFor`) is derived from the field rows and is applied on every write path.

## Record validation

`recordSchemaFor(fields)` builds a JSON Schema: each field key maps to a type-specific schema (select becomes an `enum`, currency a non-negative number, date a `format: date` string), required fields are listed, `additionalProperties: false`. `validateRecord` compiles it with Ajv in coercing mode so "5" becomes 5 and unknown keys are dropped.
