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
| `apps` | a mini-app | `tenant_id`, `slug` (unique per tenant), `name`, `description`, `prompt` (original request), `color` (one of five colour palettes, or null), `themed` (whether the palette colours the app's components; false = the app looks uncoloured) |
| `collections` | a user-defined table | `app_id`, `key` (stable, unique per app), `label` (cosmetic), `description` (one sentence the decision model reads), `date_field_key` (which field says when an entry happened), `position` |
| `fields` | a column of a collection | `collection_id`, `key` (stable, unique per collection), `label`, `type`, `required` (reserved, never set: no field is mandatory), `options` JSONB, `description` (hint for the extraction model), `position` |
| `records` | one entry | `collection_id`, `seq` (entry number per collection), `data` JSONB `{ [field.key]: value or null }`, `occurred_at` (typed copy of the date field, set by trigger), `source` (form, voice, text), timestamps; indexes `(collection_id, occurred_at, seq)`, unique `(collection_id, seq)`, GIN `jsonb_path_ops` on `data` |
| `components` | one UI block on the app page | `app_id`, `type`, `version`, `title`, `config` JSONB, `position` |
| `captures` | one ingestion attempt | `kind`, `media_key` (S3), `recorded_at` (when the client recorded it, clamped; only for the location window), `transcript`, `decision` JSONB, `extraction` JSONB, `entries` JSONB (one row per item), `confidence`, `status`, `collection_id`, `record_ids`, `error`, `timings` JSONB |
| `conversations` | one chat with the builder on the Build page (`/build`) | `id` (made in the browser, in the URL as `/build?c=<id>`), `user_id` (owner), `title` (first message, shortened), `template_slug` (the template it starts from, written on the first save and kept; null for chats from before templates came first), `messages` JSONB (AI SDK UI messages, saved after every reply); index `(user_id, updated_at)` |

Field types: `text`, `number`, `currency`, `date`, `datetime`, `boolean`, `select`, `location`. Options: `choices[{value,label,description}]` for select (value is stable, label cosmetic), `unit`, `currency` (ISO 4217), `defaultNow` for date fields.

A `location` value is `{ label, lat?, lng?, accuracy?, said? }` (`said`: the words are the person's own, the coordinates the device's) (`packages/shared/src/location.ts`): the place in words, plus the device's coordinates when it gave them. A place typed or said arrives as a string and `validateRecord` stores it as `{ label }`. Every surface shows the label with a map pin and links it to Google Maps (`mapsUrl`: the coordinates, else the label as a search). `fields.type` has no check constraint, so the new type needed no migration. Grouping, sorting and filtering read a place by its words (`placeText` in `src/lib/records.ts` and the voice agent's tools, `text()` in the template preview), never the stored JSON. How the device's position gets there: [capture pipeline, Location](capture-pipeline.md#location).

## Why rows, not DDL

- Adding a field is an INSERT into `fields`; no migration, no lock, no per-user schema drift.
- Every app is rendered by the same shell from the same seven tables, so one query path, one validator, one RLS model.
- Records store values by field key, so renaming a label never touches data.
- Removing a field is a DELETE in `fields` plus one UPDATE that strips the key from that collection's records (`data - key`). The values are gone, so a later column that gets the same key starts clean.

## Should a user table be a table or rows?

Rows. A per-user physical table would need DDL at runtime, per-table RLS, per-table migrations and would break the single shell renderer. The cost of rows is that typed constraints live in the application validator instead of the database; that validator (`recordSchemaFor`) is derived from the field rows and is applied on every write path.

## Record validation

`recordSchemaFor(fields)` builds a JSON Schema: each field key maps to a type-specific schema (select becomes an `enum`, currency a non-negative number, date a `format: date` string) that also accepts null, `additionalProperties: false`. `validateRecord` compiles it with Ajv in coercing mode so "5" becomes 5 and unknown keys are dropped.

**No field is mandatory.** An entry can carry a single value. `validateRecord` returns exactly one key per field and stores null for whatever was not given (absent, undefined or ""). The only refusals are a wrong type, a value outside a choice list, and an entry with nothing in it at all. A date field with `defaultNow` still fills itself with today when left blank. App generation never emits `required`; the `fields.required` column is reserved.

## Dynamic columns

`src/lib/schema-edit.ts`, used by the Schema view and `POST|DELETE /api/collections/[id]/fields`.

- **Add**: INSERT into `fields` with a generated snake_case key, unique in the collection. The column is appended to that collection's table components and to forms that list their fields. Existing records simply lack the key, which reads as null. The first date column added to a table becomes its `date_field_key`.
- **Remove**: `planFieldRemoval` (`src/lib/registry/dependents.ts`, pure, also used by the UI to preview) decides per component: tables and forms drop the column, a table sorted by it loses the sort, and charts, summary cards and calendars that need it are deleted. Then the field row is deleted and the key is stripped from the collection's records. A table keeps at least one column.
- If the removed column was the date field, the role passes to the next date column (or none) and every row's `occurred_at` is recomputed by the trigger.

## Reading records: each component fetches only what it draws

`src/lib/records.ts`. Nothing loads a collection in bulk, so opening an app costs the same at 100 entries and at 100,000.

| Component | Query | Returned |
| --- | --- | --- |
| summary card | one aggregate over `occurred_at >= period start` | 1 number |
| chart | `GROUP BY` category value or day/week/month of `occurred_at` | up to 50 value buckets or the newest 90 date buckets |
| table | one page of 50, keyset on `(occurred_at, seq)` when sorted by the date field, on `seq` when unsorted; offset when sorted by another field | 50 rows + a cursor |
| calendar | the visible month, grouped by day in SQL | up to 31 rows |
| apps grid | newest 6 rows of each app's first table, one lateral query | 6 rows per app |

`occurred_at` exists because JSONB cannot give an index for a key that differs per collection. The trigger `records_set_occurred_at` copies the value of the collection's date field into it (falling back to `created_at`), so period filters, calendar ranges and date sorting are plain index range scans. `record_ts(text)` parses a stored date and returns null instead of failing. Dates resolve, display and group in one zone, Asia/Kuala_Lumpur (`APP_TZ` in `src/lib/format.ts` and inside `record_ts`): the form, the records routes, the period queries and the capture pipeline's "today" (`ENTRY_TZ` in `src/lib/ingest/record.ts`). The tenant's own time zone (`tenants.time_zone`, adopted from the device) is stored but does not date entries yet; it moves to it only together with display and queries.

Field keys are always bound as parameters (`data->>$1`), never spliced into SQL.

Measured on 20,000 entries in one table (local Postgres 17, 2026-10-02): summary card 0.9 ms, table page 0.3 ms (0.6 ms deep in the data), calendar month 1.2 ms, all-time category chart 18 ms (it reads every row of that table). The Entries view sent 50 rows.

## Limits

`src/lib/limits.ts`: 3 tables per app, 10 fields per table, 10,000 entries per table. Each is checked twice: by the app
first, for a friendly message (`src/lib/record-limits.ts`: form route, capture `finish`/`confirmCapture`, Undo of a
delete, `addField`, the generate route, `checkTemplateSpec` for templates; the AI build's `lintBlueprint`), and by a
trigger as the backstop for every path (`drizzle/0000_baseline.sql`: `records_count_insert`, `collections_limit`,
`fields_limit`, raising `check_violation` with constraint names `records_per_table_limit`, `tables_per_app_limit`,
`fields_per_table_limit`).

`collections.record_count` is the live entry count, kept by triggers on `records` (+1 per inserted row, -1 per deleted
row in one statement-level update, -1/+1 when a row changes table). An unfiltered table count reads it instead of
`count(*)`; a filtered count stays exact, bounded at 10,000 rows scanned. `app_user` cannot write it (`collections_guard`).

Apps and tables made before the limits keep everything they have and keep working: the checks only refuse growth (a
new entry, column or table past the limit). Nothing is trimmed or deleted.

## Rendering

`/apps/[slug]` loads only the structure (collections, fields, component configs). The view is in the URL (`?view=overview|entries|captures|schema`), so the server renders and queries only the view on screen. In `Renderer` each data component is an async Server Component behind its own Suspense boundary: the shell appears at once and each card streams in when its query returns. A failed query becomes an error card for that component only. After a capture or a form save, `router.refresh()` re-runs just those small queries. There is no cache layer to invalidate.
