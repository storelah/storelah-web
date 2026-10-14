import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, pool } from "@/lib/db/client";
import { tenants } from "@/lib/db/schema";
import { DEMO_TENANT_ID } from "@/lib/db/tenant";
import { assertLocalSeedTarget } from "./local-only";

async function main() {
  assertLocalSeedTarget("db:seed");
  await db
    .insert(tenants)
    .values({ id: DEMO_TENANT_ID, name: "Demo tenant" })
    .onConflictDoNothing();
  const [{ count }] = await db.execute<{ count: string }>(sql`select count(*)::text as count from tenants`).then((r) => r.rows);
  console.log(`seed ok: ${count} tenant(s)`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
