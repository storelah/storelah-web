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
| `collections` | a user-defined table | `app_id`, `key` (stable, unique per app), `label` (cosmetic), `description` (one sentence the decision model reads), `date_field_key` (which field says when an entry happened), `position`, `write_policy` (open or locked), `schema_locked`, `signed_field_key` (see Who may write) |
| `fields` | a column of a collection | `collection_id`, `key` (stable, unique per collection), `label`, `type`, `required` (reserved, never set: no field is mandatory), `options` JSONB, `description` (the field's context: one line saying what its value is, which the extraction model fills the field from; mandatory, see "Field context" below), `position` |
| `records` | one entry | `collection_id`, `seq` (entry number per collection), `data` JSONB `{ [field.key]: value or null }`, `occurred_at` (typed copy of the date field, set by trigger), `source` (form, voice, text, mcp: added by an AI client over MCP; app: added by the app itself), timestamps; indexes `(collection_id, occurred_at, seq)`, unique `(collection_id, seq)`, GIN `jsonb_path_ops` on `data` |
| `components` | one UI block on the app page | `app_id`, `type`, `version`, `title`, `config` JSONB, `position` |
| `captures` | one ingestion attempt | `kind`, `media_key` (S3), `recorded_at` (when the client recorded it, clamped; only for the location window), `transcript`, `decision` JSONB, `extraction` JSONB, `entries` JSONB (one row per item), `confidence`, `status`, `collection_id`, `record_ids`, `error`, `timings` JSONB |
| `mcp_calls` | one tool call from an AI client over MCP ([mcp.md](mcp.md)) | `user_id`, `client_id` (the OAuth client), `tool`, `app_slug`, `ok`, `ms`, `created_at`; never the arguments or values; index `(tenant_id, created_at)` |
| `conversations` | one chat with the builder on the Build page (`/build`) | `id` (made in the browser, in the URL as `/build?c=<id>`), `user_id` (owner), `title` (first message, shortened), `template_slug` (the template it starts from, written on the first save and kept; null for chats from before templates came first), `messages` JSONB (AI SDK UI messages, saved after every reply); index `(user_id, updated_at)` |

Besides these, the auth tables (`auth_*`, Better Auth's) hang off the user, not a workspace, and are not under RLS.
The MCP layer ([mcp.md](mcp.md)) adds eight of them: `auth_jwks` (token signing keys), `auth_oauth_clients` (AI apps,
registered or discovered from a metadata URL), `auth_oauth_resources` and `auth_oauth_client_resources` (the `/mcp`
resource and which client may ask for it), `auth_oauth_refresh_tokens`, `auth_oauth_access_tokens` (opaque tokens only;
`/mcp` tokens are JWTs and never stored), `auth_oauth_consents` (what a person allowed which client) and
`auth_oauth_client_assertions` (replay guard for signed client assertions).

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

## Editing an entry

`PATCH /api/records/[id]` (`src/lib/record-change.ts` `changeRecord`, contract `recordUpdate`) changes some values of one entry, as checking a to-do off does (an Upcoming card's status set to its done value, or a widget's `done` and `done_at`; `packages/shared/src/records/mark-done.ts` gives both): the values given are merged over the stored ones, null or "" clears one, keys that are not the table's fields are ignored (a patch with none of them is refused), and the merged entry goes through `validateRecord` like a new one (an entry left blank is refused). The entry's row is locked until it is written, and another tenant's entry is not found. `occurred_at` follows by trigger.

**One writer.** Every change to a row of `records` goes through `writeRecords` (`src/lib/record-write.ts`); `createRecord`, `changeRecord`, `trashRecords`, `restoreRecords`, the capture pipeline, the voice agent, `locateCapture` and `removeField` decide what to write and wrap it, and `agent/tests/record-write.test.ts` fails on any other write in `src` or `agent`. `updated_at` is when a value was last edited: a change that leaves every stored value as it was writes nothing (null and never given count as the same), and the device's place and a column taken away leave it. Trash and restore keep it. Table pages carry it as `TableRow.updatedAt`.

## Dynamic columns

`src/lib/schema-edit.ts`, used by the Schema view (web and phone) and `POST /api/collections/[id]/fields`, `PATCH|DELETE /api/collections/[id]/fields/[fieldId]`.

- **Add**: INSERT into `fields` with a generated snake_case key, unique in the collection. The column is appended to that collection's table components and to forms that list their fields. Existing records simply lack the key, which reads as null. The first date column added to a table becomes its `date_field_key`.
- **Remove**: `planFieldRemoval` (`src/lib/registry/dependents.ts`, pure, also used by the UI to preview) decides per component: tables and forms drop the column, a table sorted by it loses the sort, and charts, summary cards and calendars that need it are deleted. Then the field row is deleted and the key is stripped from the collection's records. A table keeps at least one column.
- If the removed column was the date field, the role passes to the next date column (or none) and every row's `occurred_at` is recomputed by the trigger.
- **Edit the context**: `PATCH .../fields/[fieldId]` takes `{ description }` only (`updateFieldContext`); a column's key, label and type never change there. Saved empty, a context is written for the person.

## Field context

`fields.description` is a field's context: one line that says what its value is ("Amount in ringgit, digits only", "Day the bill is due"). The capture's EXTRACT step reads it to know what goes in the field, so every field has one.

- The database refuses an empty one: `fields_description_nonempty` (`CHECK (description <> '') NOT VALID`, `drizzle/0007_fields_description_nonempty.sql`), and the column has no default. NOT VALID: rows from before keep their empty context until it is filled; only new and changed rows are checked.
- Every write path writes one. A build's blueprint schema has `minLength: 1` (and `lintBlueprint` refuses one of only spaces), so a build without one gets the repair turn; the insert falls back to the label. Templates go through the same schema (`checkTemplateSpec`); an app exported as a template gives a blank context its label, and a stored spec from before is read the same way. `addField` keeps the person's words when they give any, else writes one.
- Written for the person by `src/lib/ai/field-context.ts`: one short Qwen call (`QWEN_MODEL_EXTRACT`, `src/prompts/PROMPTS-FIELD-CONTEXT`) from the app's and table's names and descriptions, the field's name, type, choices, unit and currency, and the table's other fields. It runs before the write's transaction, so no lock is held while the model answers. When the model fails, the label is stored.
- `ensureFieldContexts(tenantId, collectionId)` fills the blank contexts of one table (rows from before the constraint): it saves each line only where the context is still blank, drops the tenant's cached schema, and returns the table's fields with the label standing in for any it could not write (those stay blank in the database; this process does not ask for them again for `FIELD_CONTEXT_RETRY_MS`, 10 minutes, so a writer that keeps failing is not paid for by every capture). Two runs at once in one process share one; across processes the first saved line wins. It runs before EXTRACT reads a table that has a blank context: the speculative guess (started beside DECIDE), the winning table, the held capture's top table, and `confirmCapture` when it extracts for the table the person chose. On a capture's path the wait is bounded (`FIELD_CONTEXT_WAIT_MS`, 1.5 s, `src/lib/ingest/read-entry.ts` `withContexts`): past it, or when the run fails, a blank context reads as the field's label for that capture and the run goes on in the background.
- Edited in the Structure view: the context is the line under each column's name (web `SchemaEditor`, the phone's `CollectionSchema`); click or tap it to edit, and Save. The add-column forms keep it optional for the person, with a hint that it is written for them when left empty.

## Reading records: each component fetches only what it draws

`src/lib/records.ts`. Nothing loads a collection in bulk, so opening an app costs the same at 100 entries and at 100,000.

| Component | Query | Returned |
| --- | --- | --- |
| summary card | one aggregate over `occurred_at >= period start` | 1 number |
| chart | `GROUP BY` category value or day/week/month of `occurred_at` | up to 50 value buckets or the newest 90 date buckets |
| table | one page of 50, keyset on `(occurred_at, seq)` when sorted by the date field, on `seq` when unsorted; offset when sorted by another field | 50 rows + a cursor |
| calendar | the visible month, grouped by day in SQL | up to 31 rows |
| apps grid | newest 6 rows of each app's first table, one lateral query | 6 rows per app |
| widget | one read per kind (`src/lib/widget-data.ts`): an aggregate, per-day buckets of a week, 7 days or 52 weeks, a page of 50 entries, up to 50 open and 20 done to-dos, or each group's max | one shape per kind (`WidgetData`) |

`occurred_at` exists because JSONB cannot give an index for a key that differs per collection. The trigger `records_set_occurred_at` copies the value of the collection's date field into it (falling back to `created_at`), so period filters, calendar ranges and date sorting are plain index range scans. `record_ts(text)` parses a stored date and returns null instead of failing. Dates resolve, display and group in one zone, Asia/Kuala_Lumpur (`APP_TZ` in `src/lib/format.ts` and inside `record_ts`): the form, the records routes, the period queries and the capture pipeline's "today" (`ENTRY_TZ` in `src/lib/ingest/record.ts`). The tenant's own time zone (`tenants.time_zone`, adopted from the device) is stored but does not date entries yet; it moves to it only together with display and queries.

Field keys are always bound as parameters (`data->>$1`), never spliced into SQL.

Measured on 20,000 entries in one table (local Postgres 17, 2026-10-02): summary card 0.9 ms, table page 0.3 ms (0.6 ms deep in the data), calendar month 1.2 ms, all-time category chart 18 ms (it reads every row of that table). The Entries view sent 50 rows.

## Limits

`src/lib/limits.ts`: 4 tables per app, 10 fields per table, 10,000 entries per table. Each is checked twice: by the app
first, for a friendly message (`src/lib/record-limits.ts`: form route, capture `finish`/`confirmCapture`, Undo of a
delete, `addField`, the generate route, `checkTemplateSpec` for templates; the AI build's `lintBlueprint`), and by a
trigger as the backstop for every path (`drizzle/0000_baseline.sql`: `records_count_insert`, `fields_limit`;
`drizzle/0014_collections_limit.sql`: `collections_limit`), raising `check_violation` with constraint names
`records_per_table_limit`, `fields_per_table_limit`, `tables_per_app_limit`.

`collections.record_count` is the live entry count, kept by triggers on `records` (+1 per inserted row, -1 per deleted
row in one statement-level update, -1/+1 when a row changes table). An unfiltered table count reads it instead of
`count(*)`; a filtered count stays exact, bounded at 10,000 rows scanned. `app_user` cannot write it (`collections_guard`).

Apps and tables made before the limits keep everything they have and keep working: the checks only refuse growth (a
new entry, column or table past the limit). Nothing is trimmed or deleted.

## Who may write

`packages/shared/src/records/write-policy.ts` `decide({ policy, origin, actor, op })` says who may write what, and
`docs/architecture/template-foundation.md` section 5 has the table. Each of `createRecord`, `changeRecord`, `trashRecords` and
`restoreRecords` takes a required `actor` and asks it first (`writeRefusal`, `src/lib/record-write.ts`), so a refusal comes
back in words.

The database holds the same line (`drizzle/0015_write_policy.sql`). `withTenant(id, fn, { actor })` sets `app.write_actor` for
its transaction, and no actor counts as speech. Both triggers run on every role and pass when nested, so the cascades from
deleting an app or an account go through. They raise `check_violation`, as the limit triggers do, and `src/lib/record-limits.ts`
turns the constraint name into the same words. They stop forgetful code, not malicious SQL.

| Trigger | Refuses | Constraint |
| --- | --- | --- |
| `records_write_guard` | A changed `source`, or `source = 'app'` from anyone but the app | `records_source_fixed` |
| | A write to a locked table from anyone but the app | `records_locked_table` |
| | On an open table: deleting an app row, or changing one in any way but the app moving its date | `records_app_row` |
| | Speech storing a new negative in `signed_field_key`. It can edit another field of a row that holds one. | `records_signed_value` |
| `fields_guard` | A column change on a `schema_locked` table from anyone but the app | `fields_schema_locked` |

Tables made before this are open, with no locked schema and no signed field, so they pass at once. Each guard adds one
`collections` lookup per row written.

## Rendering

`/apps/[slug]` loads only the structure (collections, fields, component configs). The view is in the URL (`?view=overview|entries|captures|schema`), so the server renders and queries only the view on screen. In `Renderer` each data component is an async Server Component behind its own Suspense boundary: the shell appears at once and each card streams in when its query returns. A failed query becomes an error card for that component only. After a capture or a form save, `router.refresh()` re-runs just those small queries. There is no cache layer to invalidate.
