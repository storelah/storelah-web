/**
 * Foundation smoke test. Needs Postgres (docker compose) but NO AI keys.
 * Proves: blueprint lint + apply as rows, record validation on all paths
 * (no mandatory fields, missing values stored as null), component config
 * validation, per-component SQL reads (aggregates, paging, calendar), adding and
 * removing columns, and that RLS blocks cross-tenant reads.
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { applyBlueprint, lintBlueprint, type Blueprint } from "@/lib/ai/blueprint";
import { deleteApp, getAppBundle, getTableContext, listCollections, saveView } from "@/lib/apps";
import { db, pool, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { DEMO_TENANT_ID } from "@/lib/db/tenant";
import { calendarMonth, chartSeries, countRecords, customData, summaryValue, tablePage } from "@/lib/records";
import type { ChartConfig, SummaryCardConfig, TableConfig } from "@/lib/registry/components";
import { lintCustom, type CustomConfig } from "@/lib/registry/custom";
import { validateComponentConfig, validateRecord } from "@/lib/registry/validate";
import { addField, removeField } from "@/lib/schema-edit";
import { assertLocalSeedTarget } from "./local-only";

const OTHER_TENANT = "00000000-0000-4000-8000-000000000002";

const blueprint: Blueprint = {
  app: { name: "Smoke finance", slug: "smoke-finance", description: "Spending tracker used by the smoke test." },
  collections: [
    {
      key: "expenses",
      label: "Expenses",
      description: "Money spent on anything: food, transport, shopping, bills.",
      fields: [
        { key: "item", label: "Item", type: "text", description: "What was bought, as spoken.", options: {} },
        { key: "amount", label: "Amount", type: "currency", description: "Amount in ringgit, digits only.", options: { currency: "MYR" } },
        {
          key: "category",
          label: "Category",
          type: "select",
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
          description: "How it was paid.",
          options: { choices: [{ value: "cash", label: "Cash" }, { value: "card", label: "Card" }, { value: "ewallet", label: "E-wallet" }] },
        },
        { key: "date", label: "Date", type: "date", description: "Day of the purchase.", options: { defaultNow: true } },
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
  assertLocalSeedTarget("smoke");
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
  const sparse = validateRecord(fields, { item: "teh tarik" });
  expect(sparse.ok && sparse.value.amount === null && sparse.value.category === null && sparse.value.date === null, "no field is mandatory: missing values are stored as null");
  expect(!validateRecord(fields, { item: "x", amount: "lots" }).ok, "record validator still rejects a wrong type");
  const stripped = validateRecord(fields, { item: "x", amount: 5, category: "food", date: "2026-10-01", hallucinated: 1 });
  expect(stripped.ok && !("hallucinated" in stripped.value), "record validator drops unknown keys");

  // Insert records under RLS: 120 dated entries plus one that only has an item.
  const col = bundle!.collections[0];
  const collectionId = col.id;
  expect(col.dateFieldKey === "date", "collection tracks its date field");
  const day = (n: number) => `2026-${String(1 + Math.floor(n / 28)).padStart(2, "0")}-${String(1 + (n % 28)).padStart(2, "0")}`;
  const seeded = Array.from({ length: 120 }, (_, n) => {
    const v = validateRecord(fields, { item: `item ${n}`, amount: n + 1, category: n % 2 ? "food" : "transport", date: day(n) });
    if (!v.ok) throw new Error(v.errors.join("; "));
    return v.value;
  });
  await withTenant(DEMO_TENANT_ID, (tx) =>
    tx.insert(t.records).values([...seeded, sparse.ok ? sparse.value : {}].map((data) => ({ tenantId: DEMO_TENANT_ID, collectionId, data, source: "form" }))),
  );
  expect((await countRecords(DEMO_TENANT_ID, collectionId)) === 121, "owner tenant counts its 121 records");

  // occurred_at is filled by the trigger from the date field, or from created_at when the entry has no date.
  const dated = await db.execute<{ ok: boolean }>(
    sql`select bool_and(occurred_at = record_ts(data->>'date')) as ok from records where collection_id = ${collectionId}::uuid and data->>'date' is not null`,
  );
  const undated = await db.execute<{ ok: boolean }>(
    sql`select bool_and(occurred_at = created_at) as ok from records where collection_id = ${collectionId}::uuid and data->>'date' is null`,
  );
  expect(dated.rows[0].ok && undated.rows[0].ok, "trigger sets occurred_at from the date field, else created_at");

  // Aggregates run in SQL over every row, not over a capped sample.
  const sumAll: SummaryCardConfig = { collection: "expenses", label: "All", aggregate: "sum", field: "amount", period: "all" };
  expect((await summaryValue(DEMO_TENANT_ID, col, sumAll)) === 7260, "summary card sums all 120 amounts in SQL (7260)");
  expect((await summaryValue(DEMO_TENANT_ID, col, { ...sumAll, aggregate: "count", field: undefined })) === 121, "summary count includes the entry with no amount");
  const byCategory: ChartConfig = { collection: "expenses", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } };
  const pie = await chartSeries(DEMO_TENANT_ID, col, byCategory);
  expect(pie.find((p) => p.label === "Food")?.value === 3660 && pie.find((p) => p.label === "Transport")?.value === 3600 && pie.some((p) => p.label === "(none)"), "chart groups by category in SQL, using choice labels");
  const byMonth = await chartSeries(DEMO_TENANT_ID, col, { ...byCategory, kind: "bar", x: { field: "date", bucket: "month" } });
  expect(byMonth.find((p) => p.label === "2026-01")?.value === 406, "chart buckets by month on occurred_at (Jan = 406)");

  // Paging: 50 rows per page, no gaps or repeats, for each of the three sort modes.
  const walk = async (cfg: TableConfig) => {
    const seen: number[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await tablePage(DEMO_TENANT_ID, col, cfg, cursor);
      if (page.rows.length > 50) throw new Error("page larger than 50");
      seen.push(...page.rows.map((r) => r.seq));
      cursor = page.nextCursor;
      pages++;
    } while (cursor);
    return { seen, pages };
  };
  const cols = ["date", "item", "amount"];
  const bySeq = await walk({ collection: "expenses", columns: cols });
  expect(bySeq.pages === 3 && bySeq.seen.length === 121 && new Set(bySeq.seen).size === 121 && bySeq.seen[0] === 121, "table pages by entry number: 3 pages, every row once, newest first");
  const byDate = await walk({ collection: "expenses", columns: cols, sort: { field: "date", direction: "asc" } });
  expect(byDate.pages === 3 && new Set(byDate.seen).size === 121 && byDate.seen[0] === 1, "table pages by date (keyset on occurred_at): every row once, oldest first");
  const byAmount = await walk({ collection: "expenses", columns: cols, sort: { field: "amount", direction: "desc" } });
  expect(new Set(byAmount.seen).size === 121 && byAmount.seen[0] === 120 && byAmount.seen[120] === 121, "table pages by a number field: largest first, empty values last");

  const jan = await calendarMonth(DEMO_TENANT_ID, col, { collection: "expenses", dateField: "date", titleField: "item" }, "2026-01");
  expect(jan.length === 28 && jan.every((d) => d.count === 1 && d.titles.length === 1), "calendar returns one grouped row per day of the month");

  // A designed view ("custom" component): the spec is checked against the real fields, saved, and its queries run in SQL.
  const view: CustomConfig = {
    collection: "expenses",
    wide: false,
    queries: [
      { name: "food_total", kind: "value", aggregate: "sum", field: "amount", filters: [{ field: "category", op: "eq", value: "food" }] },
      { name: "big", kind: "value", aggregate: "count", filters: [{ field: "amount", op: "gt", value: 100 }] },
      { name: "by_category", kind: "series", aggregate: "sum", field: "amount", groupBy: { field: "category", bucket: "value" } },
      { name: "largest", kind: "rows", sort: { field: "amount", direction: "desc" }, limit: 3 },
    ],
    blocks: [
      { type: "progress", label: "Food", value: { query: "food_total" }, max: { number: 5000 }, style: "bar" },
      { type: "bars", title: "By category", series: "by_category" },
      { type: "repeat", rows: "largest", columns: 3, items: [{ type: "stat", label: "{item}", value: { op: "sub", a: { field: "amount" }, b: { number: 1 } } }] },
    ],
  };
  expect(lintCustom(view, col.fields).length === 0, "custom view: a sound spec passes the reference checks");
  const badView = structuredClone(view);
  badView.blocks.push({ type: "stat", label: "x", value: { field: "amount" } }, { type: "chart", title: "x", kind: "bar", series: "nope" });
  const viewErrors = lintCustom(badView, col.fields);
  expect(viewErrors.some((e) => e.includes("only works inside a repeat")) && viewErrors.some((e) => e.includes("unknown query nope")), "custom view: lint rejects a row field outside a repeat and an unknown query");
  const savedView = await saveView(DEMO_TENANT_ID, slug, "Spending view", view);
  expect(savedView.ok && (await getAppBundle(DEMO_TENANT_ID, slug))!.components.find((c) => c.type === "custom")?.valid, "custom view: saved as a component row that validates on read");
  expect(!(await saveView(DEMO_TENANT_ID, slug, "Broken", badView)).ok, "custom view: saving a broken spec is refused");
  const viewData = await customData(DEMO_TENANT_ID, col, view.queries);
  const largest = viewData.largest.kind === "rows" ? viewData.largest.rows.map((r) => r.amount) : [];
  const byCat = viewData.by_category.kind === "series" ? viewData.by_category.points : [];
  expect(
    viewData.food_total.kind === "value" && viewData.food_total.value === 3660 && viewData.big.kind === "value" && viewData.big.value === 20,
    "custom view: filtered aggregates in SQL (food 3660, 20 entries over 100)",
  );
  expect(byCat.find((p) => p.label === "Food")?.value === 3660 && JSON.stringify(largest) === "[120,119,118]", "custom view: grouped series and sorted rows");
  const theirView = await customData(OTHER_TENANT, col, view.queries);
  expect(theirView.food_total.kind === "value" && theirView.food_total.value === 0, "RLS hides a custom view's data from another tenant");

  // The stored table component pages through the API helper with its own config.
  const tableComp = bundle!.components.find((c) => c.type === "table")!;
  const ctx = await getTableContext(DEMO_TENANT_ID, tableComp.id);
  expect(ctx?.collection.id === collectionId && ctx.config.columns.length === 4, "table component resolves its config and collection");

  // Dynamic columns: add is an INSERT, remove strips values and fixes dependent components.
  const added = await addField(DEMO_TENANT_ID, collectionId, { label: "Where bought", type: "select", choices: ["Mamak", "Mall", "Online"], description: "Where it was bought" });
  expect(added.ok && added.field.key === "where_bought" && added.field.required === false && added.field.options.choices?.[0].value === "mamak", "add column: new optional field with a generated key");
  let after = (await getAppBundle(DEMO_TENANT_ID, slug))!;
  expect((after.components.find((c) => c.type === "table")!.config as TableConfig).columns.includes("where_bought"), "add column: the table shows the new column");
  const withNew = validateRecord(after.collections[0].fields, { item: "roti", where_bought: "mamak" });
  expect(withNew.ok && withNew.value.where_bought === "mamak", "records accept the new column at once");
  expect(!(await addField(DEMO_TENANT_ID, collectionId, { label: "Bad", type: "select", choices: ["only one"] })).ok, "add column: a choice column needs two choices");

  const amountField = after.collections[0].fields.find((f) => f.key === "amount")!;
  const removed = await removeField(DEMO_TENANT_ID, collectionId, amountField.id);
  expect(
    removed.ok && removed.clearedRecords === 121 && removed.removedComponents.length === 3,
    "remove column: values stripped from 121 records, the 3 components that needed it (chart, card, custom view) removed",
  );
  after = (await getAppBundle(DEMO_TENANT_ID, slug))!;
  const tableAfter = after.components.find((c) => c.type === "table")!;
  expect(tableAfter.valid && !(tableAfter.config as TableConfig).columns.includes("amount") && after.components.every((c) => c.valid), "remove column: remaining components are valid and no longer reference it");
  const leftover = await db.execute<{ n: number }>(sql`select count(*)::int as n from records where collection_id = ${collectionId}::uuid and data ? 'amount'`);
  expect(leftover.rows[0].n === 0, "remove column: no record still carries the key");

  // Removing the date field hands the role on (here: to nothing) and occurred_at falls back to created_at.
  const dateField = after.collections[0].fields.find((f) => f.key === "date")!;
  expect((await removeField(DEMO_TENANT_ID, collectionId, dateField.id)).ok, "remove the date column");
  const fallback = await db.execute<{ ok: boolean; key: string | null }>(
    sql`select bool_and(r.occurred_at = r.created_at) as ok, max(c.date_field_key) as key from records r join collections c on c.id = r.collection_id where r.collection_id = ${collectionId}::uuid`,
  );
  expect(fallback.rows[0].ok && fallback.rows[0].key === null, "without a date column occurred_at falls back to created_at");

  // RLS: another tenant sees nothing through the same query functions.
  expect((await countRecords(OTHER_TENANT, collectionId)) === 0, "RLS hides the records from another tenant");
  expect((await tablePage(OTHER_TENANT, col, { collection: "expenses", columns: cols })).rows.length === 0, "RLS hides table pages from another tenant");
  expect((await summaryValue(OTHER_TENANT, col, { ...sumAll, aggregate: "count", field: undefined })) === 0, "RLS hides aggregates from another tenant");
  expect(!(await addField(OTHER_TENANT, collectionId, { label: "Sneaky", type: "text" })).ok, "RLS blocks another tenant from adding a column");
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
  expect(await deleteApp(DEMO_TENANT_ID, slug), "deleteApp removes the app");
  expect((await getAppBundle(DEMO_TENANT_ID, slug)) === null, "deleted app is gone with its collections");
  expect((await countRecords(DEMO_TENANT_ID, collectionId)) === 0, "deleted app's records are gone (cascade)");
  await db.execute(sql`delete from tenants where id = ${OTHER_TENANT}`);
  console.log("\nall smoke checks passed");
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
