/**
 * Seeds a signed-in test user for the Expo app's Maestro flows (apps/mobile/.maestro): a workspace with an app of
 * every template Storelah has seeded (agent/tests/fixtures/templates.ts: the old apps people still have) and its
 * sample entries, a calendar (no template has one) so all fifteen view types draw, a Nest egg app
 * whose Overview leads with more glance cards than Home's sheet has room for (the sheet stops at its cap and the glance
 * scrolls; Today fits fewer rows) with a busy day of deposits, one capture and one builder chat, and Storelah's default templates (published, as `pnpm templates:seed` makes them) for Templates
 * and Build. Then prints the E2E sign-in link (scripts/dev-session.ts), the flows' SESSION_URL. Run it before
 * each run of the flows: their last flow signs out, which ends the session.
 * Test database only: it refuses anything but localhost:5499 (assertTestDatabase in scripts/local-only.ts).
 *
 *   pnpm tsx --tsconfig tsconfig.json scripts/mobile-e2e-seed.ts [email] [--reseed]
 *
 * The apps are made once per user; --reseed deletes that user's apps, captures and builder chats and makes them again.
 * Expenses is Aina's (scripts/seed-expenses-sample.ts), set up through its steps, for the simulator's screenshots beside
 * poc.html. Every day it writes is the server's (src/lib/money/clock.ts): with MONEY_TODAY=2026-11-15, the samples
 * are written around that day, as the server will read them.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { applyBlueprint } from "@/lib/ai/blueprint";
import { saveConversation } from "@/lib/conversations";
import { APP_TZ, localDate, localIso, zonedInstant } from "@storelah/shared/clock";
import { db, pool, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { ensureWorkspace } from "@/lib/db/workspace";
import { sampleRecords } from "@/lib/templates/sample";
import { needsSetup, toBlueprint, type TemplateSpec } from "@/lib/templates/spec";
import { serverToday } from "@/lib/money/clock";
import { mintSession } from "./dev-session";
import { seedExpensesSample } from "./seed-expenses-sample";
import { assertTestDatabase } from "./local-only";
import { seedTemplates } from "./templates-seed";
import { ALL_TEMPLATES } from "../agent/tests/fixtures/templates";

const DEFAULT_EMAIL = "mobile-e2e@storelah.test";
/** The app (by slug) whose table the sample capture is filed under. */
const SAMPLE_CAPTURE_APP = "gym";

/**
 * A demo app with a tall glance: three figures in a row and a list of what is due, so Home's sheet reaches its height
 * cap (HOME_SHEET_CAP in apps/mobile) and its glance scrolls. Not a template: the gallery stays as Storelah ships it.
 */
const SAVINGS: TemplateSpec = {
  app: { name: "Nest egg", slug: "nest-egg", description: "Deposits into savings jars, towards an emergency fund.", icon: "piggy_bank", iconColor: "green", color: "blue", themed: true },
  collections: [
    {
      key: "deposits",
      label: "Deposits",
      description: "Money put aside: what for, how much and into which jar.",
      fields: [
        { key: "saved_at", label: "When", type: "datetime", description: "When the money was put aside", options: { defaultNow: true } },
        { key: "note", label: "Note", type: "text", description: "What the deposit was, e.g. salary top-up", options: {} },
        { key: "amount", label: "Amount", type: "currency", description: "Amount in ringgit", options: { currency: "MYR" } },
        {
          key: "jar",
          label: "Jar",
          type: "select",
          description: "Which jar it went into",
          options: { choices: [{ value: "emergency", label: "Emergency" }, { value: "travel", label: "Travel" }, { value: "home", label: "Home" }] },
        },
      ],
    },
    {
      key: "plans",
      label: "Planned deposits",
      description: "A deposit planned for a day: what for, how much and whether it is done.",
      fields: [
        { key: "goal", label: "Deposit", type: "text", description: "What the deposit is for", options: {} },
        { key: "amount", label: "Amount", type: "currency", description: "Amount in ringgit", options: { currency: "MYR" } },
        { key: "due", label: "Due", type: "date", description: "Day it is planned for", options: {} },
        { key: "status", label: "Status", type: "select", description: "Planned or done", options: { choices: [{ value: "planned", label: "Planned" }, { value: "done", label: "Done" }] } },
      ],
    },
  ],
  components: [
    { type: "summary_card", version: 1, title: "Saved this month", config: { collection: "deposits", label: "Saved this month", aggregate: "sum", field: "amount", period: "month", compare: "previous" } },
    { type: "goal", version: 1, title: "Emergency fund", config: { collection: "deposits", aggregate: "sum", field: "amount", period: "year", target: 12000, style: "bar", label: "Saved" } },
    { type: "streak", version: 1, title: "Saving streak", config: { collection: "deposits", label: "saving day" } },
    { type: "upcoming", version: 1, title: "Planned deposits", config: { collection: "plans", dateField: "due", titleField: "goal", subtitleField: "amount", statusField: "status", doneValue: "done", overdueDays: 7, limit: 6 } },
    { type: "chart", version: 1, title: "Saved per week", config: { collection: "deposits", kind: "bar", x: { field: "saved_at", bucket: "week" }, y: { aggregate: "sum", field: "amount" }, series: "jar", stack: "stacked" } },
    { type: "form", version: 1, title: "Add deposit", config: { collection: "deposits", submitLabel: "Save deposit" } },
    { type: "table", version: 1, title: "All deposits", config: { collection: "deposits", columns: ["saved_at", "note", "amount", "jar"], sort: { field: "saved_at", direction: "desc" } } },
  ],
};

/** A busy day of deposits, so Today has more entries than fit under the capped sheet. */
const SAVINGS_TODAY: { at: string; note: string; amount: number; jar: string }[] = [
  { at: "08:05", note: "Salary top-up", amount: 500, jar: "emergency" },
  { at: "09:30", note: "Round-up from lunch", amount: 3.4, jar: "travel" },
  { at: "11:15", note: "Sold old phone", amount: 380, jar: "home" },
  { at: "13:40", note: "Coffee skipped", amount: 9, jar: "travel" },
  { at: "16:20", note: "Side job", amount: 150, jar: "emergency" },
  { at: "18:45", note: "Cashback", amount: 12.5, jar: "home" },
];

/** Inserts rows (by table key) into the tables of the app just made. */
async function insertRows(tenantId: string, appId: string, rows: Record<string, Record<string, unknown>[]>): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    for (const [key, list] of Object.entries(rows)) {
      if (list.length === 0) continue;
      const [col] = await tx
        .select({ id: t.collections.id })
        .from(t.collections)
        .where(and(eq(t.collections.appId, appId), eq(t.collections.key, key)));
      if (col) await tx.insert(t.records).values(list.map((data) => ({ tenantId, collectionId: col.id, data, source: "form" })));
    }
  });
}

async function seedSavings(tenantId: string, today: Date): Promise<void> {
  const { appId } = await applyBlueprint(tenantId, "mobile-e2e: Nest egg", toBlueprint(SAVINGS), { color: SAVINGS.app.color ?? null, themed: true });
  const rows = sampleRecords(SAVINGS, today) as Record<string, Record<string, unknown>[]>;
  const day = localDate(APP_TZ, today);
  // A datetime as the sample rows store it: ISO with the app zone's offset.
  const at = (time: string) => localIso(APP_TZ, new Date(zonedInstant(APP_TZ, `${day}T${time}`) ?? today));
  const busy = SAVINGS_TODAY.map((d) => ({ saved_at: at(d.at), note: d.note, amount: d.amount, jar: d.jar }));
  await insertRows(tenantId, appId, { ...rows, deposits: [...(rows.deposits ?? []), ...busy] });
}

/** Adds a calendar of the app's first table that has a date and a title-like field. */
async function addCalendar(tenantId: string, appId: string, tpl: (typeof ALL_TEMPLATES)[number]): Promise<void> {
  for (const c of tpl.spec.collections) {
    const date = c.fields.find((f) => f.type === "date" || f.type === "datetime");
    const title = c.fields.find((f) => f.type === "text" || f.type === "select");
    if (!date || !title) continue;
    await withTenant(tenantId, (tx) =>
      tx.insert(t.components).values({
        tenantId,
        appId,
        type: "calendar",
        version: 1,
        title: "Calendar",
        config: { collection: c.key, dateField: date.key, titleField: title.key },
        position: 99,
      }),
    );
    return;
  }
}

/** Now, on the server's day: noon of MONEY_TODAY when it pins one. */
const seedNow = (): Date => (process.env.MONEY_TODAY ? new Date(`${serverToday()}T12:00:00+08:00`) : new Date());

async function seedApps(tenantId: string, userId: string): Promise<void> {
  const today = seedNow();
  // Only setup builds Expenses: Aina's, from her answers, up to the server's today. First, so it takes its name before
  // the Expenses starter does.
  const { slug: expenses } = await seedExpensesSample(tenantId, serverToday());
  for (const [i, tpl] of ALL_TEMPLATES.entries()) {
    if (needsSetup(tpl.spec)) continue;
    const { appId } = await applyBlueprint(tenantId, `mobile-e2e: ${tpl.name}`, toBlueprint(tpl.spec), {
      color: tpl.spec.app.color ?? null,
      themed: tpl.spec.app.themed ?? true,
    });
    await insertRows(tenantId, appId, sampleRecords(tpl.spec, today));
    if (i === 0) await addCalendar(tenantId, appId, tpl);
  }
  await seedSavings(tenantId, today);
  // Home opens on the newest app, and the simulator's screenshots stand beside the prototype's Home.
  await withTenant(tenantId, (tx) => tx.update(t.apps).set({ createdAt: new Date() }).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, expenses))));
  const messages = [{ id: "m1", role: "user", parts: [{ type: "text", text: "A gym tracker" }] }] as never;
  await saveConversation(tenantId, userId, randomUUID(), messages, null);
  // Filed under Gym's first table: "Logs and Recordings" looks for it in Gym's Recordings (any table of the tenant's
  // came back in no set order, so a reseed could file it under another app).
  await withTenant(tenantId, async (tx) => {
    const [col] = await tx
      .select({ id: t.collections.id })
      .from(t.collections)
      .innerJoin(t.apps, eq(t.apps.id, t.collections.appId))
      .where(and(eq(t.collections.tenantId, tenantId), eq(t.apps.slug, SAMPLE_CAPTURE_APP)))
      .orderBy(asc(t.collections.position), asc(t.collections.createdAt))
      .limit(1);
    if (!col) throw new Error(`no ${SAMPLE_CAPTURE_APP} table to file the sample capture under; did the templates apply?`);
    await tx.insert(t.captures).values({ tenantId, kind: "text", transcript: "bench press 3 sets 60kg", status: "saved", collectionId: col.id });
  });
}

async function main() {
  assertTestDatabase("mobile-e2e-seed");
  const args = process.argv.slice(2);
  const email = args.find((a) => !a.startsWith("--")) ?? DEFAULT_EMAIL;
  const { userId, cookieHeader } = await mintSession({ email });
  // Consent is the gate's last step: given here, the flows land on the Apps tab.
  await db.update(t.authUsers).set({ aiConsentAt: new Date() }).where(eq(t.authUsers.id, userId));
  const tenantId = await ensureWorkspace(userId, email.split("@")[0]);
  const apps = await withTenant(tenantId, (tx) => tx.select({ id: t.apps.id }).from(t.apps).where(eq(t.apps.tenantId, tenantId)));
  if (apps.length > 0 && args.includes("--reseed")) {
    // seedApps also saves a capture and a builder chat each run, and a capture outlives its app (collection_id is set
    // null), so clear those too or every reseed adds another copy to Logs and Chats.
    await withTenant(tenantId, async (tx) => {
      await tx.delete(t.captures).where(eq(t.captures.tenantId, tenantId));
      await tx.delete(t.conversations).where(and(eq(t.conversations.tenantId, tenantId), eq(t.conversations.userId, userId)));
      await tx.delete(t.apps).where(eq(t.apps.tenantId, tenantId));
    });
  }
  if (apps.length === 0 || args.includes("--reseed")) await seedApps(tenantId, userId);
  await seedTemplates({ log: false });
  console.log(`storelah://dev/session?cookie=${encodeURIComponent(cookieHeader)}`);
}

main()
  .catch((e) => {
    console.error(`mobile-e2e-seed: ${(e as Error).message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
