/**
 * CI helper: applies one migrations folder exactly as drizzle would, with no adoption logic. The upgrade-path job in
 * .github/workflows/tests.yml uses it to build a database from an OLDER commit's drizzle/ folder (what production
 * already has), before running this commit's pnpm release on top. Not part of the deploy.
 *
 * Usage: tsx scripts/migrate-folder.ts <folder>
 */
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { describeDbError } from "./migrate-plan";

async function main() {
  const folder = process.argv[2];
  const connectionString = process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL;
  if (!folder || !connectionString) throw new Error("usage: tsx scripts/migrate-folder.ts <folder> (with DATABASE_DIRECT_URL or DATABASE_URL set)");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder: folder });
    console.log(`migrate-folder: ${folder} applied.`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(`migrate-folder: ${describeDbError(e)}`);
  process.exit(1);
});
