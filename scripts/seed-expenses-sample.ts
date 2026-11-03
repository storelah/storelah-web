/**
 * Aina's Expenses, as the approved prototype draws it (docs/design/expenses-template/poc.html, "Aina's sample data"):
 * set up through the setup route's own work (src/lib/templates/setup.ts) from the published template, on 25 June 2026,
 * her first pay month, with the prototype's commitments. The payday job then posts each Salary up to the server's today
 * (src/lib/money/clock.ts), SPayLater starts from the pay month under way, and her spending goes in day by day: four past pay months, and RM 806 in the one under way.
 * Run it with `MONEY_TODAY=2026-11-15` to stand on the prototype's day.
 *
 *   MONEY_TODAY=2026-11-15 pnpm tsx --tsconfig tsconfig.json scripts/seed-expenses-sample.ts [email]
 *
 * With an email, into that user's workspace; without one, into the demo tenant. A local database only
 * (scripts/local-only.ts). Run twice, it finds the app it made and changes nothing.
 */
import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { db, pool, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { serverToday } from "@/lib/money/clock";
import { tickApp } from "@/lib/money/tick";
import { setupTemplate } from "@/lib/templates/setup";
import { addDays, type Ymd } from "@storelah/shared/money/ymd";
import { runCommand } from "@/lib/money/store";
import { assertLocalSeedTarget } from "./local-only";
import { seedTemplates } from "./templates-seed";

/** The setup's client key: the same app on every run. */
export const SAMPLE_KEY = "expenses-sample-aina";
/** Her first pay month starts here: four past pay months before the one under way on 15 November. */
const SETUP_ON = "2026-06-25";
/** The pay month under way on 15 November starts here. */
const CURRENT_START = "2026-10-25";

/**
 * Her setup, with the prototype's commitments (`poc.html` ROWS): RM 1,850 a month while SPayLater hasn't started. Its
 * From in the prototype is 1 November, which isn't a pay-month start, so it's added after setup from the pay month
 * that holds it (25 October), and lands on 11 November as it does there: RM 2,030 in that month.
 */
const SAMPLE_ANSWERS = {
  salary: 3300,
  payday: 25,
  commitments: [
    { what: "Rent", amount: 750, day: 1 },
    { what: "Myvi loan", amount: 550, day: 5, until: "2027-03-31" },
    { what: "PTPTN", amount: 200, day: 10 },
    { what: "Phone", amount: 50, day: 20 },
    { what: "To Mum", amount: 300, day: 25 },
  ],
  keep: 20,
};
const SPAYLATER = { what: "SPayLater", amount: 18_000, day: 11, until: "2027-01-31" };

const CATEGORY: Record<string, string> = { Food: "food", Transport: "transport", Shopping: "shopping", Fun: "fun", Health: "health" };
const categoryOf = (name: string) => CATEGORY[name] ?? "other";

/** The prototype's spending this pay month, by its day from payday (`poc.html:807`): RM 806 in all. */
const SEED: [number, string, number, string][] = [
  [0, "Nasi kandar", 14, "Food"], [0, "Payday dinner", 28, "Food"],
  [1, "Petrol", 30, "Transport"], [1, "Nasi lemak", 7.5, "Food"], [1, "Kopi", 3.5, "Food"],
  [2, "Chicken rice", 9, "Food"], [2, "Mamak dinner", 19, "Food"],
  [3, "Grab to the office", 14, "Transport"], [3, "Lunch with team", 21, "Food"],
  [4, "Grab to the office", 14, "Transport"], [4, "Roti canai", 8, "Food"],
  [5, "Parking", 6, "Transport"], [5, "Groceries", 31, "Food"],
  [6, "Bubble tea", 11, "Food"], [6, "Steamboat", 20, "Food"],
  [7, "Mr DIY", 31, "Shopping"], [7, "Wantan mee", 14, "Food"],
  [8, "Petrol", 30, "Transport"], [8, "Kaya toast", 8, "Food"],
  [9, "Economy rice", 10, "Food"], [9, "GrabFood", 14, "Food"],
  [10, "Grab to Mid Valley", 20, "Transport"], [10, "Nasi lemak", 9, "Food"],
  [11, "GSC movie", 24, "Fun"], [11, "Popcorn", 9, "Food"],
  [12, "Parking", 6, "Transport"], [12, "Banana leaf rice", 20, "Food"],
  [13, "Bowling", 38, "Fun"], [13, "Teh ais", 6, "Food"],
  [14, "Watsons", 30, "Shopping"], [14, "Roti canai", 8, "Food"],
  [15, "Petrol", 30, "Transport"], [15, "Kopi", 6, "Food"],
  [16, "Groceries", 21, "Food"],
  [17, "Shopee shoes", 89, "Shopping"], [17, "Grab home", 18, "Transport"], [17, "Teh ais", 5, "Food"],
  [18, "Pan mee", 12, "Food"], [18, "Groceries", 18, "Food"],
  [19, "GrabFood McD", 32, "Food"], [19, "Dinner at Nando's", 30, "Food"],
  [20, "Nasi lemak", 8.5, "Food"], [20, "Grab to the office", 14, "Transport"], [20, "Teh tarik", 2.8, "Food"], [20, "Chicken rice", 6.7, "Food"],
];

/** Each past pay month's spending (`poc.html:827`), from June's on. */
const PAST = [1120, 1240, 1220, 1150];
/** What a past day's spending was on, in turn. */
const PAST_KINDS: [string, string][] = [["Groceries", "food"], ["Lunch", "food"], ["Grab", "transport"], ["Dinner", "food"], ["Shopping", "other"]];

/** A past pay month's spending day by day, as the prototype spreads it (`poc.html:852`), to the sen. */
function pastRows(): { item: string; amount: number; category: string; date: Ymd }[] {
  const rows: { item: string; amount: number; category: string; date: Ymd }[] = [];
  PAST.forEach((spent, i) => {
    const from = `2026-${String(6 + i).padStart(2, "0")}-25`;
    const to = `2026-${String(7 + i).padStart(2, "0")}-25`;
    const length = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
    const weights = Array.from({ length }, (_, d) => 1 + ((d * 7 + i * 3) % 5));
    const total = weights.reduce((a, b) => a + b, 0);
    let left = Math.round(spent * 100);
    weights.forEach((w, d) => {
      const cents = d === length - 1 ? left : Math.round((spent * 100 * w) / total);
      left -= cents;
      const [item, category] = PAST_KINDS[(d + i) % PAST_KINDS.length];
      rows.push({ item, amount: cents / 100, category, date: addDays(from, d) });
    });
  });
  return rows;
}

/** Sets Aina's Expenses up in a tenant, up to `today`. Returns the app's slug, and whether it was already there. */
export async function seedExpensesSample(tenantId: string, today: Ymd = serverToday()): Promise<{ slug: string; existed: boolean }> {
  const [found] = await withTenant(tenantId, (tx) =>
    tx.select({ slug: t.apps.slug }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.clientKey, SAMPLE_KEY))).limit(1),
  );
  if (found) return { slug: found.slug, existed: true };
  if (today < SETUP_ON) throw new Error(`The sample starts on ${SETUP_ON}; today is ${today}`);

  await seedTemplates({ log: false });
  const made = await setupTemplate(tenantId, "personal-finance", { answers: SAMPLE_ANSWERS, clientKey: SAMPLE_KEY }, { today: SETUP_ON });
  if (!made.ok) throw new Error(`Setup was refused: ${made.error}`);

  const [app] = await withTenant(tenantId, (tx) => tx.select({ id: t.apps.id }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, made.slug))).limit(1));
  await tickApp(tenantId, app.id, { today });
  if (today >= CURRENT_START) {
    const { what, amount, day, until } = SPAYLATER;
    const changed = await runCommand(tenantId, made.slug, { kind: "changeCommitments", from: CURRENT_START, rows: [{ what, amount, day }], removed: [], ends: [{ what, until }] }, "person", today);
    if (!changed?.ok) throw new Error(`SPayLater was refused: ${changed ? changed.refusal : "no app"}`);
  }

  const spending = [
    ...pastRows(),
    ...SEED.map(([d, item, amount, category]) => ({ item, amount, category: categoryOf(category), date: addDays(CURRENT_START, d) })),
  ].filter((r) => r.date <= today);
  const moneyIn = [{ source: "Freelance logo job", amount: 400, date: "2026-08-30" }].filter((r) => r.date <= today);
  await withTenant(tenantId, async (tx) => {
    const cols = await tx.select({ id: t.collections.id, key: t.collections.key }).from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, app.id)));
    const id = (key: string) => cols.find((c) => c.key === key)!.id;
    // One at a time, so the entry numbers follow the days.
    for (const data of spending) await tx.insert(t.records).values({ tenantId, collectionId: id("expenses"), data, source: "form" });
    for (const data of moneyIn) await tx.insert(t.records).values({ tenantId, collectionId: id("income"), data, source: "form" });
  });
  return { slug: made.slug, existed: false };
}

async function tenantFor(email: string | undefined): Promise<string> {
  // Loaded here: these modules read the auth settings, which the sample alone doesn't need.
  if (!email) return (await import("@/lib/db/tenant")).DEMO_TENANT_ID;
  const [user] = await db.select({ id: t.authUsers.id }).from(t.authUsers).where(eq(t.authUsers.email, email)).limit(1);
  if (!user) throw new Error(`No user ${email}: sign in once first`);
  const { ensureWorkspace } = await import("@/lib/db/workspace");
  return ensureWorkspace(user.id, email.split("@")[0]);
}

async function main() {
  assertLocalSeedTarget("seed-expenses-sample");
  const today = serverToday();
  const tenantId = await tenantFor(process.argv[2]);
  const { slug, existed } = await seedExpensesSample(tenantId, today);
  console.log(existed ? `seed-expenses-sample: ${slug} is already there.` : `seed-expenses-sample: made ${slug}, up to ${today}.`);
}

if (process.argv[1]?.endsWith("seed-expenses-sample.ts")) {
  main()
    .catch((e) => {
      console.error(`seed-expenses-sample: ${(e as Error).message}`);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
