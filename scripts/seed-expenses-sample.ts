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
import { AINA_SPENDING } from "@storelah/shared/templates/expenses-sample";
import type { Ymd } from "@storelah/shared/money/ymd";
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
  // Revision 10: an amount saved each month, never a share; the prototype's RM 254.
  save: 254,
};
const SPAYLATER = { what: "SPayLater", amount: 18_000, day: 11, until: "2027-01-31" };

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

  // The same rows the template page draws, so a past month's ring is the prototype's too.
  const spending = AINA_SPENDING.filter((r) => r.date <= today);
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

/** The workspace of the user with this email (they must have signed in once), else the demo tenant. */
export async function tenantFor(email: string | undefined): Promise<string> {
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
