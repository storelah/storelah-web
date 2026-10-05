# Admin dashboard (Payload CMS)

The admin dashboard at `/admin` is Payload CMS 3, mounted in the same Next.js app (`src/app/(payload)`; the app itself is in `src/app/(app)`, so URLs are unchanged).

## Two schemas, one database

| | Schema `public` | Schema `payload` |
| --- | --- | --- |
| Holds | the app: users, workspaces, apps, entries, captures, conversations, usage log, admin audit | Payload: `admins`, `ai_models` (model prices), preferences, locks, its migrations table |
| Migrations | `drizzle/` (drizzle-kit, `pnpm db:migrate`) | `src/payload/migrations/` (`pnpm payload:migrate`) |
| Connects as | the app's login, with RLS per tenant inside `withTenant` | the `payload_cms` role (no login of its own; the app's login switches into it) |

`payload_cms` owns the `payload` schema and has no privileges on `public`: Postgres refuses it any read or write of app data (`drizzle/0013_payload_schema.sql`). drizzle-kit only manages `public` (`schemaFilter` in `drizzle.config.ts`); the app reads model prices from `payload.ai_models` through `src/lib/db/payload-tables.ts`.

A deploy runs both: `pnpm db:migrate && pnpm payload:migrate && pnpm db:seed && pnpm models:seed && pnpm start` (`railway.json`).

## Sign-in

No Payload passwords. `src/payload/auth.ts` is a custom auth strategy: a request is an admin when its Better Auth session belongs to an admitted user whose `auth_users.role` is `admin` (read from the database on every request) and no simulate-account cookie is present. Admins are granted only with `pnpm admin:grant <email>`.

## Pages

- Native Payload collection: **Models & prices** (`ai-models`). Saving a price clears the usage logger's price cache.
- Custom views (`src/payload/views`), drawn with the app's own components (`src/admin-panel`) inside Payload's frame: **Users** (the dashboard), a user's page with **Simulate account**, **Usage**, and one model call's payload.
- The custom views read app data through `src/lib/db/read.ts`, a pool whose sessions are `default_transaction_read_only`: they can show everything and change nothing. Writes an admin makes (starting a simulation, its audit row) go through the app's guarded API routes.
- Styling: `src/app/(payload)/admin.css` brings the app's tokens (`src/app/tokens.css`) and Tailwind utilities without Tailwind's reset; `.app-view` scopes a minimal reset to the custom views.

## Commands

- `pnpm payload migrate:create <name>` after changing a Payload collection, then `pnpm payload:migrate`.
- `pnpm payload generate:importmap` after adding or moving an admin component; `pnpm payload generate:types` for `src/payload/payload-types.ts`.
