/** Creates the sample Spending app from a hand-written blueprint (no AI key needed). */
import "dotenv/config";
import { applyBlueprint, lintBlueprint } from "@/lib/ai/blueprint";
import { pool } from "@/lib/db/client";
import { DEMO_TENANT_ID } from "@/lib/db/tenant";
import { SAMPLE_SPENDING } from "@/lib/samples";
import { assertLocalSeedTarget } from "./local-only";

async function main() {
  assertLocalSeedTarget("db:seed-sample");
  const errors = lintBlueprint(SAMPLE_SPENDING);
  if (errors.length) throw new Error(errors.join("\n"));
  const { slug } = await applyBlueprint(DEMO_TENANT_ID, "Sample app seeded from src/lib/samples.ts", SAMPLE_SPENDING);
  console.log(`sample app created at /apps/${slug}`);
  await pool.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
