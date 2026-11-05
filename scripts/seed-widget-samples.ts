/**
 * Gives a signed-up dev account the three widget templates' apps (Expenses, To-do, Gym) filled with realistic
 * entries, so the Expo app's Home cards and app pages can be checked (and screenshot) against real data: two months of
 * everyday spending a little under the RM 2,500 budget (small repeat buys, the monthly bills, a dinner split with
 * friends now and then), to-dos overdue, due today, this week, later and with no date, some done this week and last and
 * a few added weeks ago and still open, and a year of a four-day split (chest, back, legs, shoulders) with weights that
 * slowly get heavier, a leg day skipped some weeks and a treadmill now and then. Deterministic: the same day gives the
 * same entries.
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

/** When an entry was added, for the few that were added before the day they are seeded (a to-do put off for weeks). */
const ADDED = new WeakMap<Row, Date>();

function financeRows(today: string, r: ReturnType<typeof rng>): Record<string, Row[]> {
  const SPENDS: [string, string, number, number][] = [
    ["Teh tarik", "food", 2.6, 3.2],
    ["Teh tarik", "food", 2.6, 3.2],
    ["Roti canai", "food", 1.8, 2.5],
    ["Nasi lemak", "food", 6.5, 9.5],
    ["Lunch with colleagues", "food", 12, 18],
    ["GrabFood", "food", 24, 35],
    ["Kopi ais", "food", 3.2, 4.5],
    ["Grab home", "transport", 14, 25],
    ["Parking", "transport", 3, 6],
    ["Shopee", "shopping", 25, 110],
    ["Watsons", "health", 15, 45],
    ["Movie", "fun", 18, 26],
  ];
  const expenses: Row[] = [];
  const income: Row[] = [];
  const spend = (date: string, item: string, category: string, amount: number, extra: Row = {}) =>
    expenses.push({ date, item, amount, category, owed: null, owed_by: null, note: null, ...extra });
  // Back into the month before last, so this month's trend has last month's same point to compare with.
  for (let n = -80; n <= 0; n++) {
    const day = addLocalDays(today, n);
    const count = n === 0 ? 2 : r.int(1, 3);
    for (let k = 0; k < count; k++) {
      const [item, category, lo, hi] = r.pick(SPENDS);
      spend(day, item, category, Math.round((lo + r.next() * (hi - lo)) * 10) / 10);
    }
    // The monthly bills on their day, and the money sent home after payday.
    if (day.endsWith("-01")) spend(day, "Room rent", "bills", 700);
    if (day.endsWith("-03")) spend(day, "PTPTN", "bills", 200);
    if (day.endsWith("-05")) spend(day, "Phone plan", "bills", 58);
    if (day.endsWith("-26")) spend(day, "To Mum and Dad", "family", 300);
    if (day.endsWith("-25")) income.push({ date: day, source: "Salary", amount: 3300, note: null });
    // A dinner split four ways every week or so: her share spent, the rest owed back.
    if (n < 0 && n % 8 === -3) spend(day, "Dinner with friends", "food", 30, { owed: 90, owed_by: "Mei, Hafiz, Wei", note: "Split 4" });
  }
  return { expenses, income };
}

function todoRows(today: string): Record<string, Row[]> {
  const monday = mondayOf(today);
  const lastMonday = addLocalDays(monday, -7);
  const daysAgo = (n: number) => new Date(Date.parse(`${addLocalDays(today, -n)}T09:00:00+08:00`));
  const open = (title: string, n: number | null, h = 10, m = 0, waited?: number): Row => {
    const row: Row = { title, due: n === null ? null : at(addLocalDays(today, n), h, m), done: false, done_at: null, note: null };
    if (waited) ADDED.set(row, daysAgo(waited));
    return row;
  };
  const done = (title: string, dueDay: string, doneDay: string, h: number): Row => ({ title, due: at(dueDay, 10, 0), done: true, done_at: at(doneDay, h, 20), note: null });
  const tasks: Row[] = [
    // Put off: added weeks ago and still open, two of them overdue.
    open("Renew road tax", -3, 9, 0, 23),
    open("Call the aircon guy", -1, 18, 0, 16),
    open("Fix the wardrobe door", null, 10, 0, 31),
    open("Pay TNB", 0, 10, 0),
    open("Collect Mum's prescription", 0, 17, 30),
    open("Return the Shopee parcel", 0, 19, 0),
    open("Book the dentist", 1, 9, 30),
    open("Buy a farewell gift for Mei", 2, 12, 0),
    open("Send the car for service", 9, 9, 0),
    open("Renew car insurance", 18, 12, 0),
    open("Change the water filter", null),
    { title: "Do e-Filing", due: null, done: false, done_at: null, note: "Before the end of April" },
  ];
  // Done this week, each up to today, and a few last week (so the trend has something to compare with).
  for (let d = monday, i = 0; d <= today; d = addLocalDays(d, 1), i++) {
    for (let k = 0; k < [2, 3, 1, 4, 2, 3, 1][i]; k++) tasks.push(done(["Pay Unifi", "Buy cat food", "Email the landlord", "Top up the phone"][k % 4], d, d, 9 + 2 * k));
  }
  for (let i = 0; i < 7; i++) {
    const d = addLocalDays(lastMonday, i);
    if (i % 2 === 0) tasks.push(done("Water the plants", d, d, 17));
  }
  return { tasks };
}

function exerciseRows(today: string, r: ReturnType<typeof rng>): Record<string, Row[]> {
  // A four-day split by weekday (Monday 0): each exercise, its muscle group, its weight a year ago (null for none),
  // the plate step and its reps.
  const SPLIT: Record<number, [string, string, number | null, number, number][]> = {
    0: [["Bench press", "chest", 40, 2.5, 8], ["Incline dumbbell press", "chest", 14, 2, 10], ["Cable fly", "chest", 10, 2.5, 12], ["Tricep pushdown", "arms", 17.5, 2.5, 12]],
    1: [["Lat pulldown", "back", 40, 2.5, 10], ["Barbell row", "back", 35, 2.5, 8], ["Pull-ups", "back", null, 1, 8], ["Bicep curl", "arms", 8, 1, 10]],
    3: [["Squat", "legs", 50, 2.5, 8], ["Leg press", "legs", 90, 5, 10], ["Crunches", "abs", null, 1, 15]],
    5: [["Shoulder press", "shoulders", 12, 2, 10], ["Lateral raise", "shoulders", 5, 1, 12], ["Wrist curl", "arms", 7, 1, 15]],
  };
  const lifts: Row[] = [];
  const thisMonday = mondayOf(today);
  // A year back: the heaviest set's 12 weeks and this month's calendar, with a year of entries behind them.
  const start = addLocalDays(thisMonday, -7 * 52);
  let skipLegs = false;
  for (let d = start; d <= today; d = addLocalDays(d, 1)) {
    const weekday = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
    if (weekday === 0) skipLegs = r.next() < 0.35;
    // Legs skipped some weeks, chest done again that Friday instead; today a session whatever the day.
    let plan = SPLIT[weekday] ?? (weekday === 4 && skipLegs ? SPLIT[0] : undefined);
    if (!plan && d === today) plan = SPLIT[0];
    if (!plan || (d < today && weekday === 3 && skipLegs) || (d < thisMonday && r.next() < 0.06)) continue;
    const weeksIn = Math.floor((Date.parse(d) - Date.parse(start)) / (7 * 86_400_000));
    for (const [exercise, group, base, step, reps] of plan) {
      // A step heavier every few weeks: the heaviest of each lift lands in the last month.
      const weight = base === null ? null : Math.round((base + weeksIn * step * 0.25) / step) * step;
      const sets = r.int(3, 5);
      const ramp = weight !== null && r.next() < 0.4 ? [weight - 2 * step, weight - step, ...Array<number>(sets - 2).fill(weight)].join(", ") : null;
      lifts.push({ date: d, exercise, muscle_group: group, sets, reps: reps + r.pick([-2, 0, 0, 2]), weight, weights: ramp, minutes: null });
    }
    if (r.next() < 0.3) lifts.push({ date: d, exercise: "Treadmill", muscle_group: "cardio", sets: null, reps: null, weight: null, weights: null, minutes: r.pick([15, 20, 25]) });
  }
  return { lifts };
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
        if (data.length)
          await tx.insert(t.records).values(data.map((row) => ({ tenantId, collectionId: col.id, data: row, source: "form", ...(ADDED.has(row) ? { createdAt: ADDED.get(row) } : {}) })));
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
