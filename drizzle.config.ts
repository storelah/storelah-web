import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL! },
  // Emit CREATE ROLE / CREATE POLICY from the schema so RLS lives next to the tables.
  entities: { roles: true },
  // Only the app's own schema. "payload" belongs to the Payload admin and its own migrations (src/payload/migrations).
  schemaFilter: ["public"],
  strict: true,
  verbose: true,
});
