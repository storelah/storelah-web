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
import { bigint, bigserial, boolean, index, integer, jsonb, numeric, pgPolicy, pgRole, pgTable, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/** Non-superuser role the app runs queries as. Created by drizzle-kit (entities.roles). */
export const appUser = pgRole("app_user");

/** Reusable RLS predicate: the row's tenant must equal the tenant set for this transaction. */
const tenantMatches = sql`tenant_id = current_setting('app.tenant_id', true)::uuid`;

function tenantPolicy(table: string) {
  return pgPolicy(`${table}_tenant_isolation`, {
    as: "permissive",
    for: "all",
    to: appUser,
    using: tenantMatches,
    withCheck: tenantMatches,
  });
}

export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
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

/** Colours a user can tag an app window with on the apps grid. */
export const APP_COLORS = ["red", "yellow", "green", "blue", "purple"] as const;
export type AppColor = (typeof APP_COLORS)[number];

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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("apps_tenant_slug").on(t.tenantId, t.slug), tenantPolicy("apps")],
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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("collections_app_key").on(t.appId, t.key), tenantPolicy("collections")],
).enableRLS();

/**
 * Supported field types. Adding a type is a code change in the registry
 * (validation + rendering), never a migration.
 */
export const FIELD_TYPES = ["text", "number", "currency", "date", "datetime", "boolean", "select"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Per-type options stored beside the field. */
export type FieldOptions = {
  /** select: the allowed values. `value` is stable, `label` is cosmetic. */
  choices?: { value: string; label: string; description?: string }[];
  /** number: display unit such as "kg", "km", "reps". */
  unit?: string;
  /** currency: ISO 4217 code such as "MYR". */
  currency?: string;
  /** date/datetime: prefill with now when the user leaves it blank. */
  defaultNow?: boolean;
};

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
    /** Hint for the extraction model, e.g. "amount in ringgit, digits only". */
    description: text("description").notNull().default(""),
    position: integer("position").notNull().default(0),
  },
  (t) => [uniqueIndex("fields_collection_key").on(t.collectionId, t.key), tenantPolicy("fields")],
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
    /** How the record was created: "form" | "voice" | "text". */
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
    tenantPolicy("records"),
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
  (t) => [index("deleted_records_batch").on(t.batchId), index("deleted_records_tenant_deleted").on(t.tenantId, t.deletedAt), tenantPolicy("deleted_records")],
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
  (t) => [index("components_app_position").on(t.appId, t.position), tenantPolicy("components")],
).enableRLS();

export const CAPTURE_STATUSES = ["saved", "needs_confirmation", "confirmed", "discarded", "failed"] as const;
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];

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
    collectionId: uuid("collection_id").references(() => collections.id, { onDelete: "set null" }),
    /** Records saved from `entries`, in the same order. */
    recordIds: uuid("record_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    error: text("error"),
    /** Per-stage timings in ms so latency can be inspected per capture. */
    timings: jsonb("timings").$type<Record<string, number>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("captures_tenant_created").on(t.tenantId, t.createdAt), tenantPolicy("captures")],
).enableRLS();

/**
 * A conversation with the builder on the home page (src/lib/ai/build-chat.ts), stored as the AI SDK's
 * UI messages so it can be reopened exactly as it was drawn: questions, build progress, view previews.
 * Owned by one signed-in user within the tenant.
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
/** What a user may do. "admin" adds the admin dashboard (users, usage, simulate account); set only by scripts/admin-grant.ts. */
export const USER_ROLES = ["user", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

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
   * The user's own workspace: everything they create lives in this tenant, so RLS shows each user only their own
   * apps, entries and conversations. Created on first admitted access (src/lib/db/tenant.ts). Users that existed
   * before per-user workspaces keep the shared tenant they used (migration 0012).
   */
  tenantId: uuid("tenant_id").references(() => tenants.id, { onDelete: "set null" }),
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
 * One row per model call. `request_id` groups the calls one user request made (a build, a capture), so a request's
 * total is a GROUP BY. Costs are computed from ai_models at write time and stored, so a later price change never
 * rewrites history. Rows are appended in batches by an in-process queue and never block or fail the call they log.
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
    /** The step within the flow: "blueprint", "plan", "code", "chat", "decide", "extract", "asr"... */
    step: text("step").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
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

