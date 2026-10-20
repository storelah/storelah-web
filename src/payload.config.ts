/**
 * Payload CMS: the admin dashboard at /admin. It owns only its own Postgres schema ("payload") and connects as the
 * payload_cms role (drizzle/0000_baseline.sql), which has no privileges on the app's tables: the app's data
 * stays under the app's own migrations and row-level security. Admin pages that show app data (users, usage) are
 * custom views that read it through a read-only connection (src/lib/db/read.ts), never through Payload.
 *
 * Sign-in is the app's own Better Auth session (src/payload/auth.ts): no Payload passwords.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { buildConfig } from "payload";
import { poolDefaults, watchPool } from "@/lib/db/pool";
import { env } from "@/lib/env";
import { Admins } from "./payload/collections/Admins";
import { AiModels } from "./payload/collections/AiModels";
import { Positions } from "./payload/collections/Positions";
import { Waitlist } from "./payload/collections/Waitlist";

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default buildConfig({
  secret: env.payloadSecret(),
  serverURL: env.auth().baseUrl,
  routes: { admin: "/admin", api: "/cms-api" },
  graphQL: { disable: true },
  telemetry: false,
  admin: {
    user: Admins.slug,
    meta: { titleSuffix: " · storelah admin" },
    importMap: { baseDir: dirname },
    components: {
      // The sidebar's top: "Back to app" and the app's pages, above Payload's collections (restyled to match).
      beforeNavLinks: ["/payload/components/AdminNav#AdminNav"],
      views: {
        dashboard: { Component: "/payload/views/UsersView#UsersView" },
        // No Payload passwords, so its sign-in screens would be dead ends: anyone they would greet is sent on instead.
        login: { Component: "/payload/views/LeaveAdminView#LeaveAdminView" },
        forgot: { Component: "/payload/views/LeaveAdminView#LeaveAdminView" },
        unauthorized: { Component: "/payload/views/LeaveAdminView#LeaveAdminView" },
        user: { Component: "/payload/views/UserView#UserView", path: "/users/:id" },
        usage: { Component: "/payload/views/UsageView#UsageView", path: "/usage", exact: true },
        call: { Component: "/payload/views/CallView#CallView", path: "/usage/:id" },
        costs: { Component: "/payload/views/CostsView#CostsView", path: "/costs", exact: true },
        conversation: { Component: "/payload/views/ConversationView#ConversationView", path: "/costs/conversations/:id" },
      },
    },
  },
  collections: [Admins, AiModels, Positions, Waitlist],
  db: postgresAdapter({
    // Every connection Payload opens runs as payload_cms: no rights on the app's tables (see the file comment). The role
    // is a session setting passed at connect, which PgBouncer's transaction pooling cannot carry, so Payload (and
    // `payload migrate`) uses the DIRECT url. Admin-only traffic: a small pool. Payload creates the Pool itself, so it gets
    // the shared settings (idle timeout, keepalive: src/lib/db/pool.ts) here and its error listener in onInit below.
    pool: { ...poolDefaults, connectionString: env.databaseDirectUrl(), options: "-c role=payload_cms", max: 3 },
    schemaName: "payload",
    // Migrations only, in development too: Payload never alters the database on its own.
    push: false,
    migrationDir: path.resolve(dirname, "payload/migrations"),
  }),
  // Without an error listener, a Payload connection dropped while idle (see src/lib/db/pool.ts) is an uncaught exception.
  onInit: (payload) => watchPool(payload.db.pool, "payload"),
  typescript: { outputFile: path.resolve(dirname, "payload/payload-types.ts") },
});
