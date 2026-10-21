/**
 * Gives a signed-up dev account the three widget templates' apps (Finance, To-do, Exercise) filled with realistic
 * entries, so the Expo app's Home cards and app pages can be checked (and screenshot) against real data: a month of
 * spending a little under budget with one day over the daily limit, to-dos overdue, due today, tomorrow and later with
 * some done this week and last, and a year of workouts about four a week with lifts that slowly get heavier (a
 * personal best in the last 30 days). Deterministic: the same day gives the same entries.
 *
 *   pnpm tsx --tsconfig tsconfig.json scripts/seed-widget-samples.ts <email> [--reseed]
 *
 * The account must exist (sign in once). An app whose slug the account already has is left alone; --reseed deletes the
 * three apps (by their template slugs: finance, todo, exercise) and makes them again. Local databases only
 * (assertLocalSeedTarget in scripts/local-only.ts): it refuses any DATABASE_URL that is not localhost or 127.0.0.1.
 */
import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { applyBlueprint } from "@/lib/ai/blueprint";
import { db, pool, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { ensureWorkspace } from "@/lib/db/workspace";
import { addLocalDays, localToday } from "@/lib/format";
import { DEFAULT_TEMPLATES } from "@/lib/templates/defaults";
import { toBlueprint } from "@/lib/templates/spec";
import { assertLocalSeedTarget } from "./local-only";

type Row = Record<string, unknown>;
const SLUGS = ["personal-finance", "todo-list", "exercise"] as const;

/** mulberry32, seeded by the day: the same day gives the same entries. */
function rng(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), pick: <T>(l: readonly T[]) => l[Math.floor(next() * l.length)] };
}

const at = (day: string, h: number, m: number) => `${day}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+08:00`;
/** Monday of the week `day` is in. */
const mondayOf = (day: string) => addLocalDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

function financeRows(today: string, r: ReturnType<typeof rng>): Record<string, Row[]> {
  const SPENDS: [string, string, number, number, string[]][] = [
    ["Nasi lemak", "food", 6, 12, ["cash", "ewallet"]],
    ["Kopi ais", "food", 3, 7, ["cash", "ewallet"]],
    ["Lunch with team", "food", 15, 35, ["card", "ewallet"]],
    ["Groceries at Jaya Grocer", "shopping", 40, 110, ["card"]],
    ["Grab to work", "transport", 9, 22, ["ewallet"]],
    ["Petrol", "transport", 50, 90, ["card"]],
    ["Parking", "transport", 3, 8, ["ewallet", "cash"]],
    ["Movie night", "fun", 20, 45, ["card", "ewallet"]],
    ["Pharmacy", "health", 12, 60, ["card", "cash"]],
    ["Shopee order", "shopping", 20, 70, ["online_banking", "card"]],
  ];
  const expenses: Row[] = [];
  // Back into the month before last, so this month's trend has last month's same point to compare with.
  for (let n = -80; n <= 0; n++) {
    const day = addLocalDays(today, n);
    const count = n === 0 ? 2 : r.int(1, 2);
    for (let k = 0; k < count; k++) {
      const [item, category, lo, hi, pays] = r.pick(SPENDS);
      expenses.push({ date: day, item, amount: Math.round((lo + r.next() * (hi - lo)) * 10) / 10, category, payment: r.pick(pays), note: null });
    }
    // The monthly bills, early each month.
    if (day.endsWith("-03")) expenses.push({ date: day, item: "TNB electricity", amount: 142.6, category: "bills", payment: "online_banking", note: null });
    if (day.endsWith("-05")) expenses.push({ date: day, item: "Unifi internet", amount: 129, category: "bills", payment: "online_banking", note: null });
  }
  // One day in the last week over the daily limit (RM 3,000 / days in the month, about RM 97).
  expenses.push({ date: addLocalDays(today, -2), item: "Dinner for Mum's birthday", amount: 168, category: "food", payment: "card", note: "Seafood at Jalan Imbi" });
  return { expenses };
}

function todoRows(today: string): Record<string, Row[]> {
  const monday = mondayOf(today);
  const lastMonday = addLocalDays(monday, -7);
  const open = (title: string, n: number, h: number, m: number): Row => ({ title, due: at(addLocalDays(today, n), h, m), done: false, done_at: null, note: null });
  const done = (title: string, dueDay: string, doneDay: string, h: number): Row => ({ title, due: at(dueDay, 10, 0), done: true, done_at: at(doneDay, h, 20), note: null });
  const tasks: Row[] = [
    open("Pay the credit card", -2, 9, 0),
    open("Reply to the landlord", -1, 18, 0),
    open("Call the bank", 0, 10, 0),
    open("Send the invoice to Kumar & Sons", 0, 15, 30),
    open("Pick up the parcel", 0, 19, 0),
    open("Book the dentist", 1, 9, 30),
    open("Renew road tax", 1, 12, 0),
    open("Plan the team lunch", 4, 12, 30),
    open("Update CV", 9, 20, 0),
    { title: "Fix the kitchen tap", due: null, done: false, done_at: null, note: "Ask the plumber for a quote" },
  ];
  // Done this week, each up to today, and a few last week (so the trend has something to compare with).
  for (let d = monday, i = 0; d <= today; d = addLocalDays(d, 1), i++) {
    for (let k = 0; k < [2, 3, 1, 4, 2, 3, 1][i]; k++) tasks.push(done(["Water the plants", "Pay TNB", "Order groceries", "Email the accountant"][k % 4], d, d, 9 + 2 * k));
  }
  for (let i = 0; i < 7; i++) {
    const d = addLocalDays(lastMonday, i);
    if (i % 2 === 0) tasks.push(done("Weekly review", d, d, 17));
  }
  return { tasks };
}

function exerciseRows(today: string, r: ReturnType<typeof rng>): Record<string, Row[]> {
  const PLANS: [string, string, [string, number][]][] = [
    ["Push day", "chest", [["Bench press", 55], ["Overhead press", 32.5], ["Incline dumbbell press", 22]]],
    ["Pull day", "back", [["Deadlift", 100], ["Barbell row", 55], ["Pull-ups", 0]]],
    ["Leg day", "legs", [["Squat", 80], ["Leg press", 140], ["Lunges", 20]]],
    ["Morning run", "cardio", []],
    ["Core and arms", "arms", [["Bicep curl", 14], ["Plank", 0]]],
  ];
  const GYMS = ["Anytime Fitness Bangsar", "Fitness First Mid Valley", "Home"];
  const workouts: Row[] = [];
  const lifts: Row[] = [];
  const thisMonday = mondayOf(today);
  // A year back: the Home heatmap's six months have the six before them to compare with (its trend).
  const start = addLocalDays(thisMonday, -7 * 52);
  const halfway = addLocalDays(thisMonday, -7 * 26);
  let i = 0;
  for (let d = start; d <= today; d = addLocalDays(d, 1)) {
    const weekday = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
    // About four a week (Mon, Tue, Thu, Sat), now and then one missed; this week every planned day so far, and today.
    const planned = [0, 1, 3, 5].includes(weekday) || d === today;
    // The older half a little less often, so the trend shows a modest rise.
    if (!planned || (d < thisMonday && r.next() < (d < halfway ? 0.3 : 0.15))) continue;
    const [name, group, moves] = PLANS[i++ % PLANS.length];
    const weeksIn = Math.floor((Date.parse(d) - Date.parse(start)) / (7 * 86_400_000));
    workouts.push({ date: d, name, muscle_group: group, duration: name === "Morning run" ? r.int(25, 40) : r.int(45, 75), where: { label: r.pick(GYMS) }, note: null });
    for (const [exercise, base] of moves) {
      // A little heavier every few weeks: the best of each lift lands in the last month.
      const weight = base === 0 ? null : Math.round((base + weeksIn * (base > 60 ? 0.6 : 0.25)) / 2.5) * 2.5;
      lifts.push({ date: d, exercise, sets: r.int(3, 5), reps: r.pick([5, 6, 8, 10, 12]), weight, workout: name });
    }
  }
  return { workouts, lifts };
}

async function main() {
  assertLocalSeedTarget("seed-widget-samples");
  const args = process.argv.slice(2);
  const email = args.find((a) => !a.startsWith("--"));
  if (!email) throw new Error("usage: seed-widget-samples.ts <email> [--reseed]");
  const [user] = await db.select({ id: t.authUsers.id }).from(t.authUsers).where(eq(t.authUsers.email, email)).limit(1);
  if (!user) throw new Error(`no account for ${email}: sign in once first`);
  const tenantId = await ensureWorkspace(user.id, email.split("@")[0]);
  const today = localToday();
  const r = rng(Number(today.replaceAll("-", "")));
  const rowsBySlug: Record<(typeof SLUGS)[number], Record<string, Row[]>> = {
    "personal-finance": financeRows(today, r),
    "todo-list": todoRows(today),
    exercise: exerciseRows(today, r),
  };

  for (const slug of SLUGS) {
    const d = DEFAULT_TEMPLATES.find((x) => x.slug === slug);
    if (!d) throw new Error(`no default template ${slug}`);
    const appSlug = d.spec.app.slug;
    const existing = await withTenant(tenantId, (tx) =>
      tx.select({ id: t.apps.id }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.slug, appSlug))),
    );
    if (existing.length && !args.includes("--reseed")) {
      console.log(`${appSlug}: already there, left alone (--reseed makes it again)`);
      continue;
    }
    if (existing.length) {
      await withTenant(tenantId, (tx) => tx.delete(t.apps).where(and(eq(t.apps.tenantId, tenantId), inArray(t.apps.id, existing.map((a) => a.id)))));
    }
    const app = await applyBlueprint(tenantId, `Sample data for the ${d.name} template`, toBlueprint(d.spec));
    let n = 0;
    await withTenant(tenantId, async (tx) => {
      const cols = await tx.select().from(t.collections).where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, app.appId)));
      for (const col of cols) {
        const data = rowsBySlug[slug][col.key] ?? [];
        // Oldest first, one statement per table: entry numbers follow the days.
        if (data.length) await tx.insert(t.records).values(data.map((row) => ({ tenantId, collectionId: col.id, data: row, source: "form" })));
        n += data.length;
      }
    });
    console.log(`${app.slug}: ${n} entries (/apps/${app.slug})`);
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
