/**
 * A money app as setup will leave one (docs/architecture/template-foundation.md section 7), for the tests and the mobile
 * smoke until the setup route arrives: Expenses' four tables, the engine's config and state, a Salary of RM 3,300 on
 * the 25th with its last two rows, Rent of RM 750 on the 1st, and a Plan keeping 20%. Dated from `today`: pay month 0
 * starts on the 25th before last, so the month under way is the second.
 *
 * Load it after DATABASE_URL points at the test database, as it loads the db client.
 */
import { randomUUID } from "node:crypto";
import type { EngineState } from "@storelah/shared/money/calendar";
import { addDays, nextMonth, onOrBefore, type Ymd } from "@storelah/shared/money/ymd";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

export type EngineApp = {
  slug: string;
  appId: string;
  tables: { spending: string; moneyIn: string; commitments: string; plan: string };
  salaryId: string;
  /** The Salary rows, oldest first, and the natural dates they came for. */
  salaryRows: { id: string; natural: Ymd }[];
  rentId: string;
  planId: string;
};

const field = (tenantId: string, collectionId: string, key: string, type: t.Field["type"], position: number) => ({
  tenantId,
  collectionId,
  key,
  label: key[0].toUpperCase() + key.slice(1),
  description: `The ${key}.`,
  type,
  position,
});

export async function makeEngineApp(tenantId: string, today: Ymd, slug = `money-${randomUUID().slice(0, 8)}`): Promise<EngineApp> {
  const last = onOrBefore(today, 25);
  const first = onOrBefore(addDays(last, -1), 25);
  const salaryId = randomUUID();
  const state: EngineState = { firstStart: first, setupOn: first, paydays: [{ from: first, day: 25, sourceId: salaryId, anchors: [] }], moved: {} };
  const config = { engine: { kind: "pay_month_money", tables: { spending: "expenses", moneyIn: "income", commitments: "commitments", plan: "plan" } } };

  return withTenant(
    tenantId,
    async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug, name: "Expenses", prompt: "Expenses", config, engineState: state }).returning({ id: t.apps.id });
      const made = await tx
        .insert(t.collections)
        .values([
          { tenantId, appId: app.id, key: "expenses", label: "Spending", dateFieldKey: "date", position: 0 },
          { tenantId, appId: app.id, key: "income", label: "Money in", dateFieldKey: "date", signedFieldKey: "amount", position: 1 },
          { tenantId, appId: app.id, key: "commitments", label: "Commitments", dateFieldKey: "from", writePolicy: "locked", schemaLocked: true, position: 2 },
          { tenantId, appId: app.id, key: "plan", label: "Plan", dateFieldKey: "from", writePolicy: "locked", schemaLocked: true, position: 3 },
        ])
        .returning({ id: t.collections.id, key: t.collections.key });
      const id = (key: string) => made.find((c) => c.key === key)!.id;
      const tables = { spending: id("expenses"), moneyIn: id("income"), commitments: id("commitments"), plan: id("plan") };
      await tx.insert(t.fields).values([
        field(tenantId, tables.spending, "item", "text", 0),
        field(tenantId, tables.spending, "amount", "currency", 1),
        field(tenantId, tables.spending, "date", "date", 2),
        field(tenantId, tables.moneyIn, "source", "text", 0),
        field(tenantId, tables.moneyIn, "amount", "currency", 1),
        field(tenantId, tables.moneyIn, "date", "date", 2),
        field(tenantId, tables.commitments, "what", "text", 0),
        field(tenantId, tables.commitments, "amount", "currency", 1),
        field(tenantId, tables.commitments, "day", "text", 2),
        field(tenantId, tables.commitments, "from", "date", 3),
        field(tenantId, tables.commitments, "until", "date", 4),
        field(tenantId, tables.plan, "from", "date", 0),
        field(tenantId, tables.plan, "keep", "number", 1),
        // Revision 10's Savings (RM), beside the share an app from before keeps.
        field(tenantId, tables.plan, "save", "currency", 2),
      ]);

      const next = nextMonth(last, 25);
      await tx.insert(t.repeatSources).values({
        id: salaryId,
        tenantId,
        appId: app.id,
        name: "Salary",
        nameKey: "salary",
        day: "25",
        startsPayMonth: true,
        steps: [{ from: first, amount: 330_000 }],
        nextNatural: next,
        nextDue: next,
      });
      const salaryRows = [first, last].map((natural) => ({ id: randomUUID(), natural }));
      const rentId = randomUUID();
      const planId = randomUUID();
      await tx.insert(t.records).values([
        ...salaryRows.map(({ id, natural }) => ({ id, tenantId, collectionId: tables.moneyIn, data: { source: "Salary", amount: 3300, date: natural }, source: "app" })),
        { id: rentId, tenantId, collectionId: tables.commitments, data: { what: "Rent", amount: 750, day: "1", from: first, until: null }, source: "app" },
        { id: planId, tenantId, collectionId: tables.plan, data: { from: first, keep: 20 }, source: "app" },
        { tenantId, collectionId: tables.spending, data: { item: "Nasi lemak", amount: 14, date: last }, source: "form" },
      ]);
      await tx.insert(t.repeatPostings).values(salaryRows.map(({ id, natural }) => ({ recordId: id, tenantId, appId: app.id, sourceId: salaryId, natural, kind: "repeat" as const })));
      return { slug, appId: app.id, tables, salaryId, salaryRows, rentId, planId };
    },
    { actor: "app" },
  );
}
