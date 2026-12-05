/**
 * Schema as data.
 *
 * The platform has ONE fixed physical schema. A user's "mini-app" never creates
 * tables or columns: an app is a row in `apps`, each of its tables is a row in
 * `collections`, each column is a row in `fields`, each entry is a row in
 * `records` whose values live in one JSONB column keyed by the field's stable
 * `key`. How the user wants a piece of UI rendered is a row in `components`
 * (registry type + version + validated JSON config).
 *
 * Every table carries `tenant_id` and a row-level-security policy that compares
 * it with the `app.tenant_id` setting the request sets inside its transaction
 * (see client.ts `withTenant`). The application connects as the non-superuser
 * role `app_user`, which cannot bypass RLS.
 */
import { sql } from "drizzle-orm";
import { bigint, bigserial, boolean, check, date, foreignKey, index, integer, jsonb, numeric, pgPolicy, pgRole, pgTable, primaryKey, real, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { APP_COLORS, CAPTURE_STAGES, CAPTURE_STATUSES, FIELD_TYPES, NOTICE_KINDS, POSTING_KINDS, TEMPLATE_CATEGORIES, TEMPLATE_GOOD_FOR_MAX, TEMPLATE_STATUSES, USER_ROLES, WRITE_POLICIES } from "@storelah/shared/domain/enums";
import type { CaptureStageDetail, FieldOptions } from "@storelah/shared/domain/enums";
import type { EngineState } from "@storelah/shared/money/calendar";
import type { RepeatStep } from "@storelah/shared/money/schedule";

// The value sets (and their doc comments) live in the shared package so the Expo app names the same values; re-exported
// so every `@/lib/db/schema` importer keeps working.
export { APP_COLORS, CAPTURE_STAGES, CAPTURE_STATUSES, FIELD_TYPES, TEMPLATE_CATEGORIES, TEMPLATE_GOOD_FOR_MAX, TEMPLATE_STATUSES, USER_ROLES, WRITE_POLICIES };
export type { AppColor, CaptureStage, CaptureStageDetail, CaptureStatus, FieldOptions, FieldType, TemplateCategory, TemplateStatus, UserRole, WritePolicy } from "@storelah/shared/domain/enums";

/** Non-superuser role the app runs queries as. Created by drizzle-kit (entities.roles). */
export const appUser = pgRole("app_user");

/** Reusable RLS predicate: the row's tenant must equal the tenant set for this transaction. */
const tenantMatches = sql`tenant_id = current_setting('app.tenant_id', true)::uuid`;

/**
 * The tenant isolation policy of a tenant-scoped table. `parents` names the row's references to other tenant-scoped
 * tables ([column, parent table]): a written row must also point only at parents this tenant can see. A foreign key
 * ignores RLS, so without this a crafted id could hang one tenant's row (a record, a field, a component) under another
 * tenant's table or app. The parent is looked up under its own policy, so another tenant's id is simply not found.
 */
function tenantPolicy(table: string, parents: [column: string, parent: string][] = []) {
  // Table and column names are constants of this file, never input.
  const owned = parents.map(([column, parent]) => sql.raw(` and (${table}.${column} is null or exists (select 1 from ${parent} p where p.id = ${table}.${column}))`));
  return pgPolicy(`${table}_tenant_isolation`, {
    as: "permissive",
    for: "all",
    to: appUser,
    using: tenantMatches,
    withCheck: parents.length ? sql`${tenantMatches}${sql.join(owned)}` : tenantMatches,
  });
}

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /**
     * The tenant's locale profile (src/lib/ingest/locale.ts): the currency a money field without its own reads in
     * (ISO 4217), the time zone "today" and "now" are read in (IANA), and the language and region (BCP 47) that names
     * the currency and orders dates. Defaults until a device tells otherwise: adopted from the first capture's device
     * locale (x-locale, x-time-zone) while `locale_set_at` is null, then kept.
     */
    currency: text("currency").notNull().default("MYR"),
    timeZone: text("time_zone").notNull().default("Asia/Kuala_Lumpur"),
    locale: text("locale").notNull().default("en-MY"),
    /** When the profile was set from a device (or by the person); null = still the defaults, never seen. */
    localeSetAt: timestamp("locale_set_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [
    // A tenant may read only its own tenant row.
    pgPolicy("tenants_self", {
      for: "select",
      to: appUser,
      using: sql`id = current_setting('app.tenant_id', true)::uuid`,
    }),
  ],
).enableRLS();

/** A mini-app: what the user asked for, plus a name. Everything else hangs off it. */
export const apps = pgTable(
  "apps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    /** The original natural-language prompt, kept so the app can be regenerated or edited later. */
    prompt: text("prompt").notNull(),
    /** Window colour on the apps grid, picked by the user to flag significance. Null = plain. */
    color: text("color", { enum: APP_COLORS }),
    /**
     * Whether the colour's palette (src/lib/themes.ts) is used inside the app: its tabs, buttons
     * and charts. False = the app looks uncoloured and the colour stays on the grid card only.
     */
    themed: boolean("themed").notNull().default(true),
    /** Home-screen icon: a key of APP_ICON_KEYS and of ICON_COLORS (src/lib/app-icons.ts). Null = derived from name and slug. */
    icon: text("icon"),
    iconColor: text("icon_color"),
    /**
     * What the app was made with, copied at adoption and never read from its template again: `engine`, `setup`,
     * `change`, `layout`, each table's `data`. Null on apps made before it. src/lib/money/store.ts reads `engine`.
     */
    config: jsonb("config").$type<Record<string, unknown>>(),
    /** The money engine's own state (packages/shared/src/money/calendar.ts EngineState), read whole. Null without one. */
    engineState: jsonb("engine_state").$type<EngineState>(),
    /**
     * The template it was made from ("Made from Expenses template") and that template's spec revision, set on every
     * adoption and setup. No foreign key: a template deleted later leaves the app as it is. Null on older apps.
     */
    templateSlug: text("template_slug"),
    templateRevision: integer("template_revision"),
    /** The phone's key for one setup, so a replayed setup returns this app (src/lib/templates/setup.ts). */
    clientKey: text("client_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("apps_tenant_slug").on(t.tenantId, t.slug),
    uniqueIndex("apps_tenant_client_key").on(t.tenantId, t.clientKey).where(sql`${t.clientKey} is not null`),
    tenantPolicy("apps"),
  ],
).enableRLS();

/** A user-defined "table". Stored as a row, never as DDL. */
export const collections = pgTable(
  "collections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    /** Stable identifier used by component configs and by the capture pipeline. Never renamed. */
    key: text("key").notNull(),
    /** Cosmetic. Safe to rename at any time. */
    label: text("label").notNull(),
    /** One sentence the decision model reads to decide whether an entry belongs here. */
    description: text("description").notNull().default(""),
    /**
     * Key of the date/datetime field that says WHEN an entry happened (the first one by position).
     * The records_set_occurred_at trigger copies that value into records.occurred_at, so period
     * filters, date charts and date sorting use a typed, indexed column. Null = no date field.
     */
    dateFieldKey: text("date_field_key"),
    position: integer("position").notNull().default(0),
    /**
     * How many entries (live records) the table holds. Kept by the records_count_* triggers (drizzle/0000_baseline.sql), never
     * written by the app: app_user's writes to it are ignored. Unfiltered counts read it instead of count(*), and the
     * insert trigger refuses an entry past MAX_ROWS_PER_TABLE (src/lib/limits.ts).
     */
    recordCount: integer("record_count").notNull().default(0),
    /**
     * Who may write the rows (packages/shared/src/records/write-policy.ts): "locked" means only the app's commands.
     * Fixed when the table is made. records_write_guard (drizzle/0015_write_policy.sql) holds every role to it.
     */
    writePolicy: text("write_policy", { enum: WRITE_POLICIES }).notNull().default("open"),
    /** The columns are the template's: fields_guard refuses a change to them from anyone but the app. */
    schemaLocked: boolean("schema_locked").notNull().default(false),
    /** The one field that may hold a negative amount, never from speech. Only a v2 template sets it. */
    signedFieldKey: text("signed_field_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("collections_app_key").on(t.appId, t.key), tenantPolicy("collections", [["app_id", "apps"]])],
).enableRLS();

/** A column of a collection. Adding a field for a user is an INSERT here. */
export const fields = pgTable(
  "fields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    /** Stable key used inside records.data. Never renamed. */
    key: text("key").notNull(),
    label: text("label").notNull(),
    type: text("type", { enum: FIELD_TYPES }).notNull(),
    /** Reserved. Nothing sets it: every field is optional and a value that was not given is stored as null. */
    required: boolean("required").notNull().default(false),
    options: jsonb("options").$type<FieldOptions>().notNull().default({}),
    /**
     * The field's context: one line saying what its value is ("Amount in ringgit, digits only"), the hint the capture's
     * EXTRACT model fills it from. Mandatory: no default, and `fields_description_nonempty` refuses an empty one (NOT
     * VALID, so rows from before it stay until src/lib/ai/field-context.ts ensureFieldContexts fills them).
     */
    description: text("description").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    uniqueIndex("fields_collection_key").on(t.collectionId, t.key),
    tenantPolicy("fields", [["collection_id", "collections"]]),
    check("fields_description_nonempty", sql`${t.description} <> ''`),
  ],
).enableRLS();

/** One entry in a collection. Values keyed by field key. */
export const records = pgTable(
  "records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    /** Human-facing entry number within its collection (#1, #2, …). Set by the records_assign_seq trigger on insert. */
    seq: integer("seq").notNull().default(0),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    /** How the record was created: "form" | "voice" | "text" | "mcp" (an AI client over /mcp). */
    source: text("source").notNull().default("form"),
    /**
     * When the entry happened: the value of the collection's date field, or created_at when the
     * entry has none. Maintained by the records_set_occurred_at trigger; never written by the app.
     */
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Period filters, calendar ranges and date-sorted pages: one index range per collection.
    index("records_collection_occurred").on(t.collectionId, t.occurredAt, t.seq),
    // Newest-first pages when a table has no sort.
    uniqueIndex("records_collection_seq").on(t.collectionId, t.seq),
    // Lets containment filters such as `data @> '{"category":"food"}'` use an index.
    index("records_data_gin").using("gin", t.data.op("jsonb_path_ops")),
    tenantPolicy("records", [["collection_id", "collections"]]),
  ],
).enableRLS();

/**
 * Entries deleted from "My data", kept for a day so Undo can put them back (src/lib/record-trash.ts). A delete moves
 * the rows here in the same transaction that removes them from records, so every read of records (tables, charts,
 * views, the AI's samples) stops seeing them at once and none of those queries needs a "not deleted" filter.
 * Restore moves them back with their id, number and timestamps. Rows older than a day are purged on the next delete.
 */
export const deletedRecords = pgTable(
  "deleted_records",
  {
    id: uuid("id").primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    // A collection removed meanwhile takes its deleted entries with it.
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    source: text("source").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    /** One delete press: Undo restores exactly the rows that went together. */
    batchId: uuid("batch_id").notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("deleted_records_batch").on(t.batchId), index("deleted_records_tenant_deleted").on(t.tenantId, t.deletedAt), tenantPolicy("deleted_records", [["collection_id", "collections"]])],
).enableRLS();

/**
 * What repeats in a money app: a salary, a side income. No current amount is kept, only dated `steps`
 * (packages/shared/src/money/schedule.ts RepeatSource). `next_natural` is the cursor, the next row's natural date, and
 * `next_due` where that row lands, which a moved start changes. Written only by src/lib/money/store.ts.
 */
export const repeatSources = pgTable(
  "repeat_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The name whatever its case or spaces, so two running sources can't share one. */
    nameKey: text("name_key").notNull(),
    /** "1" to "31", or "last". */
    day: text("day").notNull(),
    /** Only this source starts a pay month. */
    startsPayMonth: boolean("starts_pay_month").notNull().default(false),
    steps: jsonb("steps").$type<RepeatStep[]>().notNull(),
    /** Its last natural date once stopped, else null. */
    until: date("until", { mode: "string" }),
    nextNatural: date("next_natural", { mode: "string" }),
    nextDue: date("next_due", { mode: "string" }),
    /** Why the scheduled job holds it back ("table_full", "audit_failed"), else null. */
    heldReason: text("held_reason"),
    attempts: integer("attempts").notNull().default(0),
    retryAt: timestamp("retry_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("repeat_sources_active_name").on(t.appId, t.nameKey).where(sql`${t.until} is null`),
    uniqueIndex("repeat_sources_active_starter").on(t.appId).where(sql`${t.startsPayMonth} and ${t.until} is null`),
    index("repeat_sources_next_due").on(t.nextDue).where(sql`${t.nextDue} is not null`),
    tenantPolicy("repeat_sources", [["app_id", "apps"]]),
  ],
).enableRLS();

/**
 * What ties a Money in row to its source and natural date: the row it added, a top-up, or a one-off beside it. No
 * foreign key to records, so a row waiting in the trash keeps its posting. A one-off's goes when its date is changed or
 * the trash purge takes it (src/lib/record-write.ts).
 */
export const repeatPostings = pgTable(
  "repeat_postings",
  {
    recordId: uuid("record_id").primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => repeatSources.id, { onDelete: "cascade" }),
    natural: date("natural", { mode: "string" }).notNull(),
    kind: text("kind", { enum: POSTING_KINDS }).notNull(),
    /** The row a top-up or one-off sits beside. */
    ofRecord: uuid("of_record"),
  },
  (t) => [
    // One row a source added per natural date, whoever races to add it.
    uniqueIndex("repeat_postings_one_row").on(t.sourceId, t.natural).where(sql`${t.kind} = 'repeat'`),
    index("repeat_postings_app").on(t.appId),
    tenantPolicy("repeat_postings", [["app_id", "apps"], ["source_id", "repeat_sources"]]),
  ],
).enableRLS();

/**
 * A line the money engine posts to Notifications, written in the same transaction as what it says. `record_id` is the
 * row it's about, so a moved row's line can follow the move. `dedupe_key` keeps a repeated warning to one line.
 */
export const notices = pgTable(
  "notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: NOTICE_KINDS }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    recordId: uuid("record_id"),
    /** Who asked: "person", "claude" or "app". */
    actor: text("actor").notNull(),
    dedupeKey: text("dedupe_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("notices_tenant_created").on(t.tenantId, t.createdAt, t.id),
    uniqueIndex("notices_dedupe").on(t.appId, t.dedupeKey).where(sql`${t.dedupeKey} is not null`),
    tenantPolicy("notices", [["app_id", "apps"]]),
  ],
).enableRLS();

/**
 * A component instance on an app's page: WHICH registry component, WHICH
 * version of its schema, and the user's config for it (validated against
 * that version's JSON Schema before insert and before render).
 */
export const components = pgTable(
  "components",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    version: integer("version").notNull(),
    title: text("title").notNull().default(""),
    config: jsonb("config").$type<Record<string, unknown>>().notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("components_app_position").on(t.appId, t.position), tenantPolicy("components", [["app_id", "apps"]])],
).enableRLS();

/**
 * Audit trail of the capture pipeline: raw input, transcript, what the
 * decision model answered (with probabilities), what was extracted, and the
 * outcome. This is also the queue for entries awaiting user confirmation.
 */
export const captures = pgTable(
  "captures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** "voice" | "text" */
    kind: text("kind").notNull(),
    /** S3 object key of the uploaded audio, when kind = voice. */
    mediaKey: text("media_key"),
    transcript: text("transcript").notNull().default(""),
    /** Decision-model output: chosen target, label answers, probabilities, confidence, which model answered. */
    decision: jsonb("decision").$type<Record<string, unknown>>().notNull().default({}),
    /** Extraction-model output before validation. */
    extraction: jsonb("extraction").$type<Record<string, unknown>>().notNull().default({}),
    /** One item per row the entry describes ("nasi lemak and a coffee" = 2): validated, merged field values. */
    entries: jsonb("entries").$type<Record<string, unknown>[]>().notNull().default([]),
    confidence: real("confidence").notNull().default(0),
    status: text("status", { enum: CAPTURE_STATUSES }).notNull(),
    /** The step a "processing" capture is on (CAPTURE_STAGES); null before the first step and once it is final. */
    stage: text("stage", { enum: CAPTURE_STAGES }),
    /** What that step is working on (filing, extracting, saving: the table and app); null with no stage. */
    stageDetail: jsonb("stage_detail").$type<CaptureStageDetail>(),
    collectionId: uuid("collection_id").references(() => collections.id, { onDelete: "set null" }),
    /** Records saved from `entries`, in the same order. */
    recordIds: uuid("record_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    error: text("error"),
    /** Per-stage timings in ms so latency can be inspected per capture. */
    timings: jsonb("timings").$type<Record<string, number>>().notNull().default({}),
    /**
     * The browser's idempotency key for this recording or typed entry (one per outbox item): a retried upload of the
     * same entry finds this row instead of creating a second capture. Null for captures that did not come from the web.
     */
    clientKey: text("client_key"),
    /** The app the entry was restricted to (captured from inside an app page), kept so a resumed job routes the same way. */
    appId: uuid("app_id"),
    /**
     * The entry this capture changes (a preview's "Change by voice"), kept so a resumed job changes the same one. Null
     * for every other capture. No foreign key: a deleted entry fails the change in words (pipeline.ts changeEntry).
     */
    recordId: uuid("record_id"),
    /**
     * The client that sent it makes a spoken change the dock mic hears and shows it with Undo (its
     * `x-capture-version`, packages/shared/src/api/contracts.ts CHANGES_SINCE), kept so a resumed job decides the same.
     * False for the web, older phone builds and AI clients: the mic only adds there (pipeline.ts EDIT_REFUSED).
     */
    mayChange: boolean("may_change").notNull().default(false),
    /**
     * When the person recorded or typed it, as the client's outbox says (clamped by the capture route to no later than
     * the upload and no earlier than the outbox keeps entries). Null for captures that did not say (older clients, the
     * voice agent): created_at stands in. Read only to decide whether the device's position still describes where the
     * entry was made (src/lib/ingest/locate.ts); never trusted for anything else.
     */
    recordedAt: timestamp("recorded_at", { withTimezone: true }),
    /** Who sent it (auth_users.id), so a job resumed after a restart is still billed to them. */
    userId: text("user_id"),
    /** Background processing attempts started (src/lib/ingest/jobs.ts); a capture past the maximum is failed. */
    attempts: integer("attempts").notNull().default(0),
    /** Last time a job claimed the row; a "processing" row not touched for a while is considered abandoned. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("captures_tenant_created").on(t.tenantId, t.createdAt),
    uniqueIndex("captures_tenant_client_key").on(t.tenantId, t.clientKey),
    // The resume sweep reads only unfinished rows; partial, so it stays tiny.
    index("captures_processing").on(t.updatedAt).where(sql`status = 'processing'`),
    // The Unsaved count (apps.ts unsavedCount, the Expo app's red dot, read with every first page of the log): partial,
    // so it holds only the captures waiting on the person.
    index("captures_tenant_unsaved").on(t.tenantId).where(sql`status = 'needs_confirmation'`),
    // No trigram index for memory's `%` lookup (src/lib/ingest/memory.ts): under RLS the planner cannot use one (pg_trgm's
    // operators are not leakproof, so the tenant policy filters first), so the lookup scans the tenant's own captures.
    tenantPolicy("captures", [["collection_id", "collections"]]),
  ],
).enableRLS();

/**
 * A person changing an entry that a capture saved (voice or text), within a day of it being saved: each one says the
 * capture did not store what they meant. The admin users page counts them as "misses" in a window chosen when it reads
 * (src/lib/admin/misses.ts), so the window is never frozen here. Written by changeRecord on a person's PATCH only (an AI
 * client's change over /mcp is not a correction). No foreign key to the entry: a delete and its Undo keep the history.
 */
export const recordEdits = pgTable(
  "record_edits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    recordId: uuid("record_id").notNull(),
    /** The entry's source when it was changed: "voice" | "text". */
    source: text("source").notNull(),
    /** When the capture saved the entry (records.created_at). */
    recordCreatedAt: timestamp("record_created_at", { withTimezone: true }).notNull(),
    /** The fields the change set to a different value, by key and type: never their values. */
    changes: jsonb("changes").$type<RecordEditChange[]>().notNull(),
    /** Sent as a tick (PATCH intent "tick": a card or row's done or status quick-set), not a correction. Kept, never counted as a miss. */
    tick: boolean("tick").notNull(),
    editedAt: timestamp("edited_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("record_edits_edited").on(t.editedAt), index("record_edits_tenant_record").on(t.tenantId, t.recordId), tenantPolicy("record_edits", [["collection_id", "collections"]])],
).enableRLS();

export type RecordEditChange = { key: string; type: string };

/**
 * A conversation with the builder, stored as the AI SDK's UI messages: questions, build progress, view previews.
 * Owned by one signed-in user within the tenant. Building an app by chat has ended (/api/conversations refuses); the
 * rows are kept, and nothing reads them any more.
 */
export const conversations = pgTable(
  "conversations",
  {
    /** Generated in the browser when the conversation starts, so the URL can name it before the first save. */
    id: uuid("id").primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    /** The person's first message, shortened. */
    title: text("title").notNull().default(""),
    /**
     * The template the conversation builds on (templates.slug), picked before the first message. The builder treats its
     * structure as the starting point; kept so a reopened conversation continues from the same base. Null only for
     * conversations from before templates came first. No foreign key: a template deleted later leaves the chat readable.
     */
    templateSlug: text("template_slug"),
    messages: jsonb("messages").$type<unknown[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("conversations_user_updated").on(t.userId, t.updatedAt), tenantPolicy("conversations")],
).enableRLS();

/*
 * Auth tables, owned by Better Auth (src/lib/auth.ts). Not tenant-scoped and
 * not under RLS: they are read and written only by the auth server through
 * the owner connection, never inside withTenant.
 */
export const authUsers = pgTable("auth_users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /** When this user entered the pre-release code. Null = signed in but not let in yet. */
  prereleaseAt: timestamp("prerelease_at", { withTimezone: true }),
  role: text("role", { enum: USER_ROLES }).notNull().default("user"),
  /**
   * When this user agreed to their recordings and text being processed by the AI services the privacy policy names
   * (POST /api/me/consent, from the app's consent screen). Null = not asked yet; the app asks before any AI work.
   */
  aiConsentAt: timestamp("ai_consent_at", { withTimezone: true }),
  /**
   * When this user first finished (or skipped) the phone's first-open tour (round 93; POST /api/me/tour). Null = not
   * yet, so every account, an existing one included, is shown it once; per account, not per device.
   */
  tourSeenAt: timestamp("tour_seen_at", { withTimezone: true }),
  /**
   * When this user answered the phone's "Set up Expenses" popup, Set up now or Later (round 93; POST
   * /api/me/expenses-offer). Null = not yet: an account without Expenses, an existing one included, is offered it once.
   */
  expensesOfferedAt: timestamp("expenses_offered_at", { withTimezone: true }),
  /**
   * The user's own workspace: everything they create lives in this tenant, so RLS shows each user only their own
   * apps, entries and conversations. Created on first admitted access (src/lib/db/tenant.ts), so null until then.
   * One user, one tenant, enforced here: the tenant is the isolation boundary (RLS compares rows with it), so two users
   * on one tenant would see each other's data. Unique (nulls distinct): any number of users may still have none.
   */
  tenantId: uuid("tenant_id")
    .references(() => tenants.id, { onDelete: "set null" })
    .unique("auth_users_tenant_id_unique"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("auth_sessions_user").on(t.userId)],
);

export const authAccounts = pgTable(
  "auth_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("auth_accounts_user").on(t.userId)],
);

export const authVerifications = pgTable("auth_verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/*
 * OAuth tables of the MCP layer (src/lib/auth.ts: the jwt(), mcp() and cimd() plugins), owned by Better Auth like the
 * auth_* tables above and mapped to its model names in drizzleAdapter's schema option. Property names are Better
 * Auth's field names (the adapter matches columns by them), column names snake_case. Not tenant-scoped and not under
 * RLS: they hang off the user, not a workspace, and only the auth server and the /mcp route's consent check read them,
 * on the owner connection. String lists are text[] and JSON is jsonb, as Better Auth's own generator writes them.
 */

/** The signing keys of the access tokens (jwt()). The private key is encrypted with BETTER_AUTH_SECRET. */
export const authJwks = pgTable("auth_jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  alg: text("alg"),
  crv: text("crv"),
});

/**
 * An AI client that may ask for tokens: registered by DCR (POST /api/auth/oauth2/register, no user), or discovered from
 * its Client ID Metadata Document (`client_discovery_id` "cimd", `client_id` is the document's URL).
 */
export const authOauthClients = pgTable(
  "auth_oauth_clients",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled").default(false),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: text("scopes").array(),
    clientCredentialsScopes: text("client_credentials_scopes").array().default(sql`'{}'::text[]`),
    userId: text("user_id").references(() => authUsers.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts").array(),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris").array().notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types").array(),
    responseTypes: text("response_types").array(),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata"),
  },
  (t) => [index("auth_oauth_clients_user").on(t.userId)],
);

/** A protected resource tokens are issued for: mcp() seeds one row, `<BETTER_AUTH_URL>/mcp`, when the server starts. */
export const authOauthResources = pgTable("auth_oauth_resources", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes").array(),
  customClaims: jsonb("custom_claims"),
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").default(false),
  disabled: boolean("disabled").default(false),
  createdAt: timestamp("created_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
  policyVersion: integer("policy_version").default(1),
  metadata: jsonb("metadata"),
});

/** Which client may ask for which resource; every registered client is linked to the MCP resource. */
export const authOauthClientResources = pgTable(
  "auth_oauth_client_resources",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull(),
    resourceId: text("resource_id").notNull(),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }),
  },
  // Foreign keys named here: drizzle's generated names run past Postgres's 63 characters and would be cut.
  (t) => [
    foreignKey({ name: "auth_oauth_client_resources_client_fk", columns: [t.clientId], foreignColumns: [authOauthClients.clientId] }).onDelete("cascade"),
    foreignKey({ name: "auth_oauth_client_resources_resource_fk", columns: [t.resourceId], foreignColumns: [authOauthResources.identifier] }).onDelete("cascade"),
    index("auth_oauth_client_resources_client").on(t.clientId),
    index("auth_oauth_client_resources_resource").on(t.resourceId),
    uniqueIndex("auth_oauth_client_resources_pair").on(t.clientId, t.resourceId),
  ],
);

/**
 * A refresh token (only with the offline_access scope). Rotated on every use: the old row gets `revoked` and
 * `rotated_at`, and a reuse after the 30 s window revokes the whole family.
 */
export const authOauthRefreshTokens = pgTable(
  "auth_oauth_refresh_tokens",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id").notNull(),
    sessionId: text("session_id").references(() => authSessions.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }),
    revoked: timestamp("revoked", { withTimezone: true }),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: timestamp("rotation_replay_expires_at", { withTimezone: true }),
    authTime: timestamp("auth_time", { withTimezone: true }),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (t) => [
    foreignKey({ name: "auth_oauth_refresh_tokens_client_fk", columns: [t.clientId], foreignColumns: [authOauthClients.clientId] }).onDelete("cascade"),
    index("auth_oauth_refresh_tokens_client").on(t.clientId),
    index("auth_oauth_refresh_tokens_session").on(t.sessionId),
    index("auth_oauth_refresh_tokens_user").on(t.userId),
    index("auth_oauth_refresh_tokens_code").on(t.authorizationCodeId),
  ],
);

/** An opaque access token. Only written for a token request without `resource`; /mcp's tokens are JWTs and never land here. */
export const authOauthAccessTokens = pgTable(
  "auth_oauth_access_tokens",
  {
    id: text("id").primaryKey(),
    token: text("token").unique(),
    clientId: text("client_id").notNull(),
    sessionId: text("session_id").references(() => authSessions.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => authUsers.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    refreshId: text("refresh_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }),
    revoked: timestamp("revoked", { withTimezone: true }),
    confirmation: jsonb("confirmation"),
    scopes: text("scopes").array().notNull(),
  },
  (t) => [
    foreignKey({ name: "auth_oauth_access_tokens_client_fk", columns: [t.clientId], foreignColumns: [authOauthClients.clientId] }).onDelete("cascade"),
    foreignKey({ name: "auth_oauth_access_tokens_refresh_fk", columns: [t.refreshId], foreignColumns: [authOauthRefreshTokens.id] }).onDelete("cascade"),
    index("auth_oauth_access_tokens_client").on(t.clientId),
    index("auth_oauth_access_tokens_session").on(t.sessionId),
    index("auth_oauth_access_tokens_user").on(t.userId),
    index("auth_oauth_access_tokens_code").on(t.authorizationCodeId),
    index("auth_oauth_access_tokens_refresh").on(t.refreshId),
  ],
);

/**
 * What a person allowed a client (the consent page's Allow), one row per client and user. The /mcp route reads it on
 * every call, so deleting it disconnects the client at once, not when its access token expires.
 */
export const authOauthConsents = pgTable(
  "auth_oauth_consents",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => authOauthClients.clientId, { onDelete: "cascade" }),
    userId: text("user_id").references(() => authUsers.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (t) => [index("auth_oauth_consents_client").on(t.clientId), index("auth_oauth_consents_user").on(t.userId)],
);

/** Replay guard for private_key_jwt client assertions (ChatGPT signs its token requests): the id is a digest of the jti. */
export const authOauthClientAssertions = pgTable("auth_oauth_client_assertions", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/**
 * One tool call over MCP (src/lib/mcp/server.ts): who, from which AI client, which tool and app, whether it worked
 * and how long it took. Feeds the Connected AIs activity list and the usage metrics. Tenant-scoped under RLS like the
 * person's data, written inside withTenant; never holds the arguments or the values.
 */
export const mcpCalls = pgTable(
  "mcp_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    /** The OAuth client (the token's azp): a CIMD URL or a DCR client id. */
    clientId: text("client_id").notNull(),
    tool: text("tool").notNull(),
    appSlug: text("app_slug"),
    ok: boolean("ok").notNull(),
    ms: integer("ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // created_at alone for the 90-day purge, which runs across every tenant (src/lib/mcp/connections.ts).
  (t) => [index("mcp_calls_tenant_created").on(t.tenantId, t.createdAt), index("mcp_calls_created").on(t.createdAt), tenantPolicy("mcp_calls")],
).enableRLS();

export type App = typeof apps.$inferSelect;
export type Collection = typeof collections.$inferSelect;
export type Field = typeof fields.$inferSelect;
export type RecordRow = typeof records.$inferSelect;
export type Component = typeof components.$inferSelect;
export type Capture = typeof captures.$inferSelect;

/*
 * Tokens spent per Qwen model, counted by the app (src/lib/ai/usage.ts) because Model Studio has no API for the
 * remaining free quota. Not tenant-scoped and not under RLS: the quota belongs to the one API key the whole app
 * uses, so it is read and written only through the owner connection, never inside withTenant.
 */
export const modelUsage = pgTable("model_usage", {
  model: text("model").primaryKey(),
  inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
  outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
  calls: integer("calls").notNull().default(0),
  /** Set when Model Studio refused a call because the model's free quota is used up (a 403). */
  exhaustedAt: timestamp("exhausted_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/*
 * Model catalogue and consumption log. Not tenant-scoped and not under RLS: written by the app through the owner
 * connection (src/lib/usage) and read only by admins (the usage view of the Payload admin).
 */

/** Which product flow a model call served, for "app building vs data ingestion". */
export const USAGE_FLOWS = ["build_chat", "build_app", "design_view", "ingest", "other"] as const;
export type UsageFlow = (typeof USAGE_FLOWS)[number];

/**
 * What a call is billed by. Chat and decision models bill tokens (input_tokens / output_tokens); realtime speech-to-text
 * bills seconds of audio sent and text-to-speech bills characters, both in `quantity`. A model's price in
 * payload.ai_models is always "per 1M units" of the row's unit.
 */
export const USAGE_UNITS = ["tokens", "seconds", "chars"] as const;
export type UsageUnit = (typeof USAGE_UNITS)[number];

/** latency_daily scopes: one user request end to end, or a stage inside one (src/lib/usage/latency.ts). */
export const LATENCY_SCOPES = ["request", "step"] as const;
export type LatencyScope = (typeof LATENCY_SCOPES)[number];

/** A zeroed latency histogram (src/lib/usage/latency.ts: 12 buckets), the default of every latency_hist column. */
const EMPTY_HIST = sql`'{0,0,0,0,0,0,0,0,0,0,0,0}'::bigint[]`;

/**
 * Model usage per Kuala Lumpur calendar day, user, flow, step, model and unit: the source of every money and usage
 * figure (/admin/usage, /admin/costs, the users dashboard). The usage queue (src/lib/usage/queue.ts) groups each batch
 * in memory by this key and adds it with ONE `INSERT ... ON CONFLICT DO UPDATE SET x = x + excluded.x`, in the same
 * transaction as model_usage and the debug log rows, so a retried batch is never counted twice. Its size grows with
 * days × active users × distinct (flow, step, model), not with calls. Costs are computed from ai_models at write time.
 *
 * `user_id` is null for calls nobody opened a request for (scripts, background work): the key is a NULLS NOT DISTINCT
 * unique constraint, so those calls share one row per day like any user's. No foreign key on purpose: deleting a user
 * must neither drop spend already billed (cascade) nor merge it into the no-user row (set null would collide with
 * it). `tenant_id` is informational (the tenant of the latest call), not part of the key.
 * Not tenant-scoped and not under RLS: written through the owner connection, read only by admins.
 */
export const aiUsageDaily = pgTable(
  "ai_usage_daily",
  {
    day: date("day", { mode: "string" }).notNull(),
    userId: text("user_id"),
    tenantId: uuid("tenant_id"),
    flow: text("flow", { enum: USAGE_FLOWS }).notNull(),
    step: text("step").notNull(),
    model: text("model").notNull(),
    unit: text("unit", { enum: USAGE_UNITS }).notNull().default("tokens"),
    calls: integer("calls").notNull().default(0),
    errors: integer("errors").notNull().default(0),
    inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
    outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
    /** Seconds of audio ("seconds") or characters ("chars"); 0 on a tokens row, as in ai_usage_log. */
    quantity: numeric("quantity", { precision: 20, scale: 4, mode: "number" }).notNull().default(0),
    cost: numeric("cost", { precision: 16, scale: 8, mode: "number" }).notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    /**
     * Latency of the calls that measured one (src/lib/usage/latency.ts): how many, their summed and largest duration,
     * and the count per fixed bucket. A call logged without a duration (the voice agent's per-minute speech billing)
     * counts in `calls` but not here, so timed_calls <= calls.
     */
    timedCalls: integer("timed_calls").notNull().default(0),
    durationMsSum: bigint("duration_ms_sum", { mode: "number" }).notNull().default(0),
    durationMsMax: integer("duration_ms_max").notNull().default(0),
    latencyHist: bigint("latency_hist", { mode: "number" }).array().notNull().default(EMPTY_HIST),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("ai_usage_daily_key").on(t.day, t.userId, t.flow, t.step, t.model, t.unit).nullsNotDistinct(),
    index("ai_usage_daily_user_day").on(t.userId, t.day),
  ],
);

/**
 * Latency per Kuala Lumpur day, user, scope and name, for timings that are not billed calls (src/lib/usage/latency.ts):
 * scope "request" is one user request end to end (an ingestion, an app build, a voice turn), named by its kind; scope
 * "step" is a stage inside one (a capture's transcribe / decide / extract, the voice agent's ASR final, TTS first
 * audio, LLM first token, DB save). Written by the usage queue in the same flush and transaction as ai_usage_daily, with
 * the same additive upsert, so it grows with days × users × names, never with requests. `samples` counts every
 * request (errors included), `timed` those with a duration; the histogram, sum and max cover the timed ones.
 * Not tenant-scoped and not under RLS, like the other usage tables; no foreign key on user_id for the same reasons.
 */
export const latencyDaily = pgTable(
  "latency_daily",
  {
    day: date("day", { mode: "string" }).notNull(),
    userId: text("user_id"),
    scope: text("scope", { enum: LATENCY_SCOPES }).notNull(),
    name: text("name").notNull(),
    samples: integer("samples").notNull().default(0),
    errors: integer("errors").notNull().default(0),
    timed: integer("timed").notNull().default(0),
    durationMsSum: bigint("duration_ms_sum", { mode: "number" }).notNull().default(0),
    durationMsMax: integer("duration_ms_max").notNull().default(0),
    latencyHist: bigint("latency_hist", { mode: "number" }).array().notNull().default(EMPTY_HIST),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("latency_daily_key").on(t.day, t.userId, t.scope, t.name).nullsNotDistinct(), index("latency_daily_user_day").on(t.userId, t.day)],
);

/**
 * The per-call DEBUG log: a bounded sample of calls with their trimmed payload, for the admin's payload view. Money and
 * usage figures never come from here (they come from ai_usage_daily). Which calls are kept is set by USAGE_CALL_LOG
 * (off | errors | sample, the default: errors plus USAGE_CALL_LOG_SAMPLE of requests | all) and rows older than
 * USAGE_CALL_LOG_DAYS are purged by the queue; see src/lib/usage/queue.ts. `request_id` groups the calls one user
 * request made (a build, a capture, a voice conversation). Costs are computed from ai_models at write time.
 */
export const aiUsageLog = pgTable(
  "ai_usage_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    requestId: uuid("request_id").notNull(),
    userId: text("user_id").references(() => authUsers.id, { onDelete: "set null" }),
    tenantId: uuid("tenant_id"),
    flow: text("flow", { enum: USAGE_FLOWS }).notNull(),
    /** The step within the flow: "blueprint", "plan", "chat", "decide", "extract", "asr"... */
    step: text("step").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    unit: text("unit", { enum: USAGE_UNITS }).notNull().default("tokens"),
    /**
     * Billed units of a "seconds" or "chars" row (audio seconds sent to ASR, characters sent to TTS), costed as
     * quantity × input price / 1M. Always 0 on a "tokens" row: its units are the two token columns, and keeping
     * quantity out of them means no sum ever counts a token twice.
     */
    quantity: numeric("quantity", { precision: 16, scale: 4, mode: "number" }).notNull().default(0),
    inputCost: numeric("input_cost", { precision: 16, scale: 8, mode: "number" }).notNull().default(0),
    outputCost: numeric("output_cost", { precision: 16, scale: 8, mode: "number" }).notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    durationMs: integer("duration_ms"),
    status: text("status", { enum: ["ok", "error"] }).notNull().default("ok"),
    error: text("error"),
    /** What was sent and returned, trimmed to a few KB, for the admin's payload view. */
    payload: jsonb("payload").$type<Record<string, unknown>>(),
  },
  (t) => [
    index("ai_usage_log_at").on(t.at),
    index("ai_usage_log_user_at").on(t.userId, t.at),
    index("ai_usage_log_flow_at").on(t.flow, t.at),
    index("ai_usage_log_request").on(t.requestId),
  ],
);

/**
 * USD per component, as stored in voice_conversations.breakdown. LLM is split by flow: llmBuild = build_chat +
 * build_app + design_view, llmIngest = ingest (web capture and voice). Jev is its own bucket.
 */
export type CostBreakdownJson = { asr: number; tts: number; llmBuild: number; llmIngest: number; jev: number; other: number };

/** One billed line of a voice conversation: its calls per (step, model, unit), costed by the agent's meter. */
export type ConversationLineJson = {
  step: string;
  model: string;
  unit: UsageUnit;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  quantity: number;
  costUsd: number;
};

/**
 * One row per voice conversation (one LiveKit agent session), for "a 7 minute conversation cost USD 0.014". The id is
 * the request_id of every usage call the conversation made (uuidv5 of the agent's session id). Upserted by the agent
 * every minute and once more at session end, so a crashed worker loses at most a minute. Every figure is the agent
 * meter's own (agent/usage/meter.ts): it sees each call logged under the conversation id and costs it from the same
 * price list as the usage queue, so billed figures (asr_seconds_sent, tts_chars, tokens, cost, breakdown, lines) need
 * no per-call rows; the same calls also go to ai_usage_daily. Not tenant-scoped and not under RLS, like the usage
 * tables: written through the owner connection, read only by admins.
 */
export const voiceConversations = pgTable(
  "voice_conversations",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id").references(() => authUsers.id, { onDelete: "set null" }),
    tenantId: uuid("tenant_id"),
    room: text("room"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    /** Null until the session ended cleanly; a crashed session keeps the last periodic snapshot. */
    endedAt: timestamp("ended_at", { withTimezone: true }),
    durationMs: integer("duration_ms").notNull().default(0),
    turns: integer("turns").notNull().default(0),
    /** Seconds of audio sent to the ASR (billed) and seconds the session received from the microphone. */
    asrSecondsSent: numeric("asr_seconds_sent", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
    asrSecondsHeard: numeric("asr_seconds_heard", { precision: 12, scale: 3, mode: "number" }).notNull().default(0),
    /** Characters sent to the TTS provider (billed), served from the phrase cache (free), and audio produced. */
    ttsChars: integer("tts_chars").notNull().default(0),
    ttsCachedChars: integer("tts_cached_chars").notNull().default(0),
    ttsAudioMs: integer("tts_audio_ms").notNull().default(0),
    ttsProvider: text("tts_provider").notNull().default(""),
    llmInputTokens: integer("llm_input_tokens").notNull().default(0),
    llmOutputTokens: integer("llm_output_tokens").notNull().default(0),
    jevInputTokens: integer("jev_input_tokens").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 16, scale: 8, mode: "number" }).notNull().default(0),
    breakdown: jsonb("breakdown").$type<CostBreakdownJson>().notNull().default({ asr: 0, tts: 0, llmBuild: 0, llmIngest: 0, jev: 0, other: 0 }),
    /** Per (step, model, unit): calls, tokens, quantity and USD, so the conversation page needs no per-call rows. */
    lines: jsonb("lines").$type<ConversationLineJson[]>().notNull().default([]),
    /**
     * Turn latency (end of the user's turn → first audio of the reply), from the turn log: turns with a reply heard,
     * their summed duration and the fixed-bucket histogram (src/lib/usage/latency.ts), for the conversation's avg / p95.
     */
    timedTurns: integer("timed_turns").notNull().default(0),
    turnLatencyMsSum: bigint("turn_latency_ms_sum", { mode: "number" }).notNull().default(0),
    turnLatencyMsMax: integer("turn_latency_ms_max").notNull().default(0),
    turnLatencyHist: bigint("turn_latency_hist", { mode: "number" }).array().notNull().default(EMPTY_HIST),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("voice_conversations_user_started").on(t.userId, t.startedAt), index("voice_conversations_started").on(t.startedAt)],
);

/**
 * Seconds of active app use per user per calendar day in Kuala Lumpur, added to by the browser's heartbeat
 * (POST /api/activity, at most 75 s per call). One row per user and day, so a month of use is 30 rows, not 40K
 * heartbeats. Not tenant-scoped and not under RLS: written through the owner connection, read only by admins.
 */
export const userActivityDaily = pgTable(
  "user_activity_daily",
  {
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    activeSeconds: integer("active_seconds").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] }), index("user_activity_daily_day").on(t.day)],
);

/** Every privileged admin action (simulating an account, changing a role), with who, whom, when and from where. */
export const adminAudit = pgTable(
  "admin_audit",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    adminId: text("admin_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    targetUserId: text("target_user_id").references(() => authUsers.id, { onDelete: "set null" }),
    ip: text("ip"),
    userAgent: text("user_agent"),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
  },
  (t) => [index("admin_audit_at").on(t.at), index("admin_audit_admin").on(t.adminId, t.at)],
);

/**
 * Per-user request counters for the rate limits and weekly quotas on the routes that call paid models
 * (src/lib/rate-limit.ts): one row per (bucket, user, window length, window start), where bucket is "burst:<action>"
 * (per minute) or "quota:build" / "quota:ingest" (per week from Monday 00:00 Kuala Lumpur, shown on Settings), counted up by ONE atomic `INSERT ... ON CONFLICT DO UPDATE ... WHERE
 * hits < limit`, so every replica shares the count and it is safe behind PgBouncer in transaction mode. Rows past
 * `expires_at` are deleted now and then by the limiter. Not tenant-scoped and not under RLS: owner connection only.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    bucket: text("bucket").notNull(),
    /** Who is counted: the user id, or "ip:<salted hash>" for a per-IP limit (src/lib/ip-hash.ts; never the address). */
    subject: text("subject").notNull(),
    windowSeconds: integer("window_seconds").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    hits: integer("hits").notNull().default(0),
    /** The end of the window: the row can go once this has passed. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.bucket, t.subject, t.windowSeconds, t.windowStart] }), index("rate_limits_expires").on(t.expiresAt)],
);

/** Who may read a template: anyone once it is published, its own tenant always. */
const templateReadable = sql`status = 'published' OR tenant_id = current_setting('app.tenant_id', true)::uuid`;

/**
 * An app's structure, shareable (src/lib/templates): identity, tables with their typed columns, and components, never
 * an entry. `tenant_id` null = a Storelah default, seeded by scripts/templates-seed.ts on the owner connection; RLS
 * gives app_user no way to write one. A tenant writes only its own rows; published rows are readable by every tenant.
 * The templates_guard trigger keeps app_user from setting adopt_count, slug, created_at or starter itself; the count only
 * moves through template_adopted(), a SECURITY DEFINER function (drizzle/0000_baseline.sql).
 */
export const templates = pgTable(
  "templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Global and stable: the template's URL. */
    slug: text("slug").notNull().unique(),
    /** The author's workspace; null = a Storelah default. */
    tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    /** Shown on the template ("Storelah" for defaults), copied from the author's profile when drafted. */
    authorName: text("author_name").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    /** One of TEMPLATE_CATEGORIES, picked when it is drafted. */
    category: text("category", { enum: TEMPLATE_CATEGORIES }).notNull().default("other"),
    /**
     * A starter: one of Storelah's general bases (an expense tracker, a to-do list), listed on the Build page. Only the three featured
     * templates show in the gallery. Only the seed sets it (templates_guard).
     */
    starter: boolean("starter").notNull().default(false),
    /** Who or what it is for, in a line or two (its page's paragraph when it has no story). Empty = the description stands in. */
    goodFor: text("good_for").notNull().default(""),
    /**
     * One person's use of it in a short paragraph, told on its page in place of good_for. Only the seed writes it
     * (Storelah's featured templates); a published template has none.
     */
    story: text("story").notNull().default(""),
    /** Things to say to it, as said ("Squat 3x8 at 80"): its page's "Say it like this". Only the seed writes them. */
    examples: text("examples").array().notNull().default(sql`'{}'::text[]`),
    /** The app's home-screen icon and its colour (src/lib/app-icons.ts keys). */
    icon: text("icon"),
    iconColor: text("icon_color"),
    /** The app's colour palette (src/lib/themes.ts), or null for plain. */
    color: text("color", { enum: APP_COLORS }),
    /** The structure: a TemplateSpec (src/lib/templates/spec.ts). */
    spec: jsonb("spec").$type<Record<string, unknown>>().notNull(),
    status: text("status", { enum: TEMPLATE_STATUSES }).notNull().default("draft"),
    /**
     * Apps made from it by anyone. Moved only by template_adopted(). Unused since round 93 (nothing counts or reads it);
     * kept for the deploy window, when a running older server still reads it, and dropped in a later release.
     */
    adoptCount: integer("adopt_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [
    index("templates_status_published").on(t.status, t.publishedAt),
    index("templates_tenant").on(t.tenantId),
    pgPolicy("templates_read", { as: "permissive", for: "select", to: appUser, using: templateReadable }),
    pgPolicy("templates_insert", { as: "permissive", for: "insert", to: appUser, withCheck: tenantMatches }),
    pgPolicy("templates_update", { as: "permissive", for: "update", to: appUser, using: tenantMatches, withCheck: tenantMatches }),
    pgPolicy("templates_delete", { as: "permissive", for: "delete", to: appUser, using: tenantMatches }),
  ],
).enableRLS();

export type Template = typeof templates.$inferSelect;
