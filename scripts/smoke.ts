/**
 * Foundation smoke test. Needs Postgres (docker compose) but NO AI keys.
 * Proves: blueprint lint + apply as rows, record validation on all paths,
 * component config validation, and that RLS blocks cross-tenant reads.
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { applyBlueprint, lintBlueprint, type Blueprint } from "@/lib/ai/blueprint";
import { getAppBundle, listCollections, listRecords } from "@/lib/apps";
import { db, pool, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { DEMO_TENANT_ID } from "@/lib/db/tenant";
import { validateComponentConfig, validateRecord } from "@/lib/registry/validate";

const OTHER_TENANT = "00000000-0000-4000-8000-000000000002";

const blueprint: Blueprint = {
  app: { name: "Smoke finance", slug: "smoke-finance", description: "Spending tracker used by the smoke test." },
  collections: [
    {
      key: "expenses",
      label: "Expenses",
      description: "Money spent on anything: food, transport, shopping, bills.",
      fields: [
        { key: "item", label: "Item", type: "text", required: true, description: "What was bought, as spoken.", options: {} },
        { key: "amount", label: "Amount", type: "currency", required: true, description: "Amount in ringgit, digits only.", options: { currency: "MYR" } },
        {
          key: "category",
          label: "Category",
          type: "select",
          required: true,
          description: "Kind of spending.",
          options: {
            choices: [
              { value: "food", label: "Food", description: "Meals, drinks, groceries" },
              { value: "transport", label: "Transport", description: "Grab, petrol, parking, tolls" },
              { value: "other", label: "Other" },
            ],
          },
        },
        {
          key: "payment",
          label: "Payment method",
          type: "select",
          required: false,
          description: "How it was paid.",
          options: { choices: [{ value: "cash", label: "Cash" }, { value: "card", label: "Card" }, { value: "ewallet", label: "E-wallet" }] },
        },
        { key: "date", label: "Date", type: "date", required: true, description: "Day of the purchase.", options: { defaultNow: true } },
      ],
    },
  ],
  components: [
    { type: "summary_card", version: 1, title: "Spent this month", config: { collection: "expenses", label: "Spent", aggregate: "sum", field: "amount", period: "month" } },
    { type: "form", version: 1, title: "Add expense", config: { collection: "expenses" } },
    { type: "chart", version: 1, title: "By category", config: { collection: "expenses", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } } },
    { type: "table", version: 1, title: "Recent", config: { collection: "expenses", columns: ["date", "item", "amount", "category"], sort: { field: "date", direction: "desc" } } },
  ],
};

function expect(cond: unknown, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok   ${msg}`);
}

async function main() {
  // Blueprint lint catches bad references.
  expect(lintBlueprint(blueprint).length === 0, "valid blueprint passes lint");
  const broken = structuredClone(blueprint);
  (broken.components[2].config as { x: { field: string } }).x.field = "nope";
  expect(lintBlueprint(broken).some((e) => e.includes("unknown field nope")), "lint rejects a chart over an unknown field");

  // Component config validation against the registry.
  expect(!validateComponentConfig("chart", 1, { collection: "expenses", kind: "donut" }).ok, "registry rejects an unknown chart kind");
  expect(!validateComponentConfig("table", 99, {}).ok, "registry rejects an unknown version");

  // Apply as rows.
  await db.insert(t.tenants).values({ id: OTHER_TENANT, name: "Other tenant" }).onConflictDoNothing();
  const { slug } = await applyBlueprint(DEMO_TENANT_ID, "smoke test prompt", blueprint);
  const bundle = await getAppBundle(DEMO_TENANT_ID, slug);
  expect(bundle && bundle.collections.length === 1 && bundle.collections[0].fields.length === 5, "blueprint applied as collection + field rows");
  expect(bundle!.components.every((c) => c.valid), "stored component configs validate on read");

  // Record validation with coercion (what the form and the LLM both produce).
  const fields = bundle!.collections[0].fields;
  const good = validateRecord(fields, { item: "nasi lemak", amount: "5", category: "food", date: "2026-10-01" });
  expect(good.ok && good.value.amount === 5, "record validator coerces '5' to 5");
  expect(!validateRecord(fields, { item: "x", amount: 5, category: "snacks", date: "2026-10-01" }).ok, "record validator rejects a value outside the select choices");
  expect(!validateRecord(fields, { item: "x", amount: 5, category: "food" }).ok, "record validator requires the date");
  const stripped = validateRecord(fields, { item: "x", amount: 5, category: "food", date: "2026-10-01", hallucinated: 1 });
  expect(stripped.ok && !("hallucinated" in stripped.value), "record validator drops unknown keys");

  // Insert a record under RLS, then prove another tenant cannot see it.
  const collectionId = bundle!.collections[0].id;
  await withTenant(DEMO_TENANT_ID, (tx) => tx.insert(t.records).values({ tenantId: DEMO_TENANT_ID, collectionId, data: good.ok ? good.value : {}, source: "form" }));
  const mine = await listRecords(DEMO_TENANT_ID, [collectionId]);
  expect(mine.length >= 1, "owner tenant reads its record");
  const theirs = await listRecords(OTHER_TENANT, [collectionId]);
  expect(theirs.length === 0, "RLS hides the record from another tenant");
  const theirApps = await listCollections(OTHER_TENANT);
  expect(theirApps.length === 0, "RLS hides collections from another tenant");
  let crossInsertBlocked = false;
  try {
    await withTenant(OTHER_TENANT, (tx) => tx.insert(t.records).values({ tenantId: DEMO_TENANT_ID, collectionId, data: {}, source: "form" }));
  } catch {
    crossInsertBlocked = true;
  }
  expect(crossInsertBlocked, "RLS blocks inserting a row for another tenant");

  // Clean up.
  await db.execute(sql`delete from apps where slug = ${slug}`);
  await db.execute(sql`delete from tenants where id = ${OTHER_TENANT}`);
  console.log("\nall smoke checks passed");
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
