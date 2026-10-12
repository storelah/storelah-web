/**
 * Tables owned by the Payload admin, declared for the app to read and append to, typed. Kept out of schema.ts on
 * purpose: drizzle.config.ts reads schema.ts, and these tables belong to Payload's own migrations
 * (src/payload/migrations), never to drizzle-kit's.
 */
import { boolean, integer, numeric, pgSchema, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Every model the app may call, with its price, so each logged call can be costed when it is written. Owned by the
 * Payload admin (collection "ai-models", src/payload/collections/AiModels.ts): its table lives in the "payload" schema
 * and its migrations are Payload's, so drizzle-kit ignores it (schemaFilter in drizzle.config.ts). Declared here only
 * so the app can read prices and add a model it meets for the first time, typed.
 */
export const payloadSchema = pgSchema("payload");

export const aiModels = payloadSchema.table("ai_models", {
  id: serial("id").primaryKey(),
  /** The provider's model id, as sent in the request (e.g. "qwen3.8-max", "qwen3-asr-flash", "jev-latest"). */
  modelId: text("model_id").notNull().unique(),
  provider: text("provider").notNull().default("dashscope"),
  label: text("label"),
  /** What the prices are per million of (a pg enum Payload owns; read as text). See USAGE_UNITS in schema.ts. */
  unit: text("unit", { enum: ["tokens", "seconds", "chars"] }).notNull().default("tokens"),
  /** Prices per million units (tokens, seconds or characters, per `unit`), in `currency`. Zero until an admin sets them; calls are then logged at no cost. */
  inputPricePerMTok: numeric("input_price_per_m_tok", { mode: "number" }).notNull().default(0),
  outputPricePerMTok: numeric("output_price_per_m_tok", { mode: "number" }).notNull().default(0),
  currency: text("currency").notNull().default("USD"),
  active: boolean("active").default(true),
  /** Offered in the app builder's model picker ("Show in app builder"); only BUILD_MODELS ids can be on. See src/lib/ai/build-models.ts. */
  buildEnabled: boolean("build_enabled").default(false),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
});

/**
 * Open roles for the landing page's "We're hiring" section (collection "positions", src/payload/collections/Positions.ts).
 * Read by src/lib/positions.ts and seeded by scripts/positions-seed.ts. Each array field is its own table, as Payload
 * stores them: one row per item, `_order` from 1, `_parent_id` the position, `id` a string Payload makes.
 */
export const positions = payloadSchema.table("positions", {
  id: serial("id").primaryKey(),
  title: varchar("title").notNull(),
  slug: varchar("slug").notNull().unique(),
  order: numeric("order", { mode: "number" }).default(0),
  published: boolean("published").default(true),
  summary: varchar("summary"),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
});

const positionItems = (name: string) =>
  payloadSchema.table(name, {
    order: integer("_order").notNull(),
    parentId: integer("_parent_id")
      .notNull()
      .references(() => positions.id, { onDelete: "cascade" }),
    id: varchar("id").primaryKey(),
    item: varchar("item").notNull(),
  });

/** "What we're looking for" bullets of a position. */
export const positionRequirements = positionItems("positions_requirements");
/** "Tools and things you understand" bullets of a position. */
export const positionTools = positionItems("positions_tools");

/**
 * Everyone who joined the waitlist (collection "waitlist", src/payload/collections/Waitlist.ts): the one list of them,
 * shown in the Payload admin. POST /api/waitlist adds rows and src/lib/waitlist.ts records whether the confirmation
 * email went out. One row per address, trimmed and lower-cased.
 */
export const waitlist = payloadSchema.table("waitlist", {
  id: serial("id").primaryKey(),
  email: varchar("email").notNull().unique(),
  source: varchar("source"),
  /** No database default (Payload sets it in the app): filled here when a row is added without one. */
  joinedAt: timestamp("joined_at", { withTimezone: true, precision: 3 }).notNull().$defaultFn(() => new Date()),
  confirmationSentAt: timestamp("confirmation_sent_at", { withTimezone: true, precision: 3 }),
  confirmationError: varchar("confirmation_error"),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true, precision: 3 }),
  userAgent: varchar("user_agent"),
  ipHash: varchar("ip_hash"),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
});
