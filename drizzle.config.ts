import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  // Migrations bypass PgBouncer: DDL and drizzle's migration lock want a real session, not a pooled transaction.
  dbCredentials: { url: (process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL)! },
  // Emit CREATE ROLE / CREATE POLICY from the schema so RLS lives next to the tables.
  entities: { roles: true },
  // Only the app's own schema. "payload" belongs to the Payload admin and its own migrations (src/payload/migrations).
  schemaFilter: ["public"],
  strict: true,
  verbose: true,
});
