/**
 * Made-up entries for previewing a template: a template never carries anyone's records, so its preview draws these.
 * Pure and deterministic: the same spec and day always give the same rows (seeded from the app and table keys), with no
 * database and no clock of its own, so a server render and a client render agree.
 *
 * Per table, entries over the last 60 days at a steady daily rate (about one a day; a shop's sales 10 to 16 a day),
 * so this week and last, or this month and last, hold about as many and compare believably; at least one on each of
 * the six days before today and a couple today (a shop: most of a day's sales so far). A table whose entries are not
 * dated as they happen (savings jars, bills) has 8 to 20, spread over its dates. Amounts are spread evenly over their
 * range along the days (a low-discrepancy sequence, not independent draws), so no week is all big or all small spends. Values follow the field's type and what its key, label and unit suggest: a select favours its first
 * choices, a pipeline stage has every stage and fewer at each later one, a status is mostly finished in the past and
 * open in the future, amounts and measures sit in a believable range (reps 5–15, body weight 60–85 kg drifting down),
 * text comes from a small word bank chosen by the field's name.
 *
 * Three kinds of table get entries that hang together instead (shapes), so a preview reads like one person's real log:
 * a strength log (an exercise, sets and a weight) is twelve weeks of a four-day split, each exercise filed under its
 * muscle group, its weight climbing slowly, a leg day now and then skipped; a spending log (what, an amount, a
 * category of food and transport) is a month of everyday Kuala Lumpur spends, each with its own category and price,
 * the small repeat buys most often, the monthly bills on their day and a dinner split with friends now and then; a
 * to-do list (a done flag over a planned date) is life admin, mostly done when past, open ahead, a few with no date;
 * money coming in is the salary on the 25th.
 */
import { APP_TZ } from "../format";
import type { LocationValue } from "../location";
import type { TemplateCollection, TemplateField, TemplateSpec } from "./spec";

export type SampleValue = string | number | boolean | null | LocationValue;
export type SampleRow = Record<string, SampleValue>;

// ---- randomness ------------------------------------------------------------------------------------------------------

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** mulberry32: small, fast, good enough for sample data. */
function rng(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    between: (min: number, max: number) => min + next() * (max - min),
    pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)],
    chance: (p: number) => next() < p,
  };
}
type Rng = ReturnType<typeof rng>;

// ---- days ------------------------------------------------------------------------------------------------------------

/** YYYY-MM-DD of a Date in the app's time zone, or the string as given. */
function dayOf(today: Date | string): string {
  if (typeof today === "string") return today.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(today);
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const pad = (n: number) => String(n).padStart(2, "0");

// ---- what a field is about -------------------------------------------------------------------------------------------

/** A date that is planned rather than recorded: may lie ahead. */
const PLANNED = /due|deadline|renew|expir|next|appointment|schedul|plan|deliver|day$|^day|trip_date|start/;
const STATUS = /status|stage|state|progress/;
/** A pipeline's stage: every stage reached by someone, fewer at each later one (a funnel narrows). */
const PIPELINE = /stage|pipeline|funnel/;
const DONE = /^(done|paid|taken|complete|completed|closed|won|delivered|finished|booked|yes)$/;
const BAD = /^(missed|lost|cancel|cancelled|late|skipped|overdue)$/;

const words = (f: TemplateField) => `${f.key} ${f.label} ${f.options.unit ?? ""}`.toLowerCase();

/** `drift`: the value moves steadily over the 60 days (body weight going down) instead of jumping around. */
type Range = { min: number; max: number; step: number; drift?: boolean };

function numberRange(f: TemplateField, context: string): Range {
  const w = words(f);
  const unit = (f.options.unit ?? "").toLowerCase();
  if (/fat|%|percent/.test(w)) return { min: 12, max: 32, step: 0.1 };
  if (/rep/.test(w)) return { min: 5, max: 15, step: 1 };
  if (/\bsets?\b/.test(w)) return { min: 2, max: 5, step: 1 };
  if (/body|weigh_in|bodyweight/.test(w) || (/weight/.test(w) && /weigh|body/.test(context))) return { min: 60, max: 85, step: 0.1, drift: true };
  if (/kg|lb|weight|load/.test(w)) return { min: 10, max: 120, step: 2.5 };
  if (/kcal|calor/.test(w)) return { min: 120, max: 800, step: 10 };
  if (/step/.test(w)) return { min: 3000, max: 14000, step: 100 };
  if (/\bkm\b|distance/.test(w)) return { min: 1, max: 15, step: 0.1 };
  if (/\bml\b|water/.test(w)) return { min: 150, max: 750, step: 50 };
  if (/hour|sleep|\bh\b/.test(w)) return { min: 4, max: 9, step: 0.5 };
  // A habit's check-in counts (a streak's daily minimum is usually 15 to 20 minutes).
  if (/min|duration|time/.test(w) && /habit/.test(context)) return { min: 20, max: 60, step: 5 };
  if (/min|duration|time/.test(w)) return { min: 10, max: 90, step: 5 };
  if (/day/.test(w)) return { min: 1, max: 21, step: 1 };
  if (/pax|guests|people|headcount/.test(w)) return { min: 10, max: 80, step: 5 };
  if (/qty|quantity|count|items|pcs|units?/.test(w)) return { min: 1, max: 6, step: 1 };
  if (/rating|score|mood|stars?/.test(w)) return { min: 1, max: 5, step: 1 };
  if (/\bmg\b|dose/.test(w)) return { min: 5, max: 500, step: 5 };
  if (/page/.test(w)) return { min: 5, max: 60, step: 1 };
  if (unit) return { min: 1, max: 50, step: 1 };
  return { min: 1, max: 100, step: 1 };
}

function currencyRange(f: TemplateField, context: string): Range {
  const w = words(f);
  if (/target|budget|goal|limit/.test(w)) return { min: 500, max: 10000, step: 100 };
  if (/saved|balance|deposit/.test(w)) return { min: 100, max: 8000, step: 50 };
  if (/rent|salary|income/.test(w)) return { min: 800, max: 4500, step: 50 };
  if (/value|deal|quote|order|invoice/.test(w) || /order|catering|invoice|deal/.test(context)) return { min: 80, max: 2500, step: 10 };
  if (/bill/.test(context)) return { min: 30, max: 400, step: 0.1 };
  return { min: 3, max: 220, step: 0.1 };
}

const round = (v: number, step: number) => Math.round(Math.round(v / step) * step * 100) / 100;

/**
 * Mostly small amounts with the odd large one (log-uniform), as money really is spent. `u` (0 to 1): where in the
 * range, when the caller spreads its values evenly; random otherwise.
 */
function amount(r: Rng, range: Range, u = r.next()): number {
  const v = Math.exp(Math.log(range.min) + u * (Math.log(range.max) - Math.log(range.min)));
  return round(Math.min(range.max, Math.max(range.min, v)), range.step);
}

// ---- text ------------------------------------------------------------------------------------------------------------

/** Places a sample location field picks from (a template preview's map links point at real spots in Kuala Lumpur). */
const SAMPLE_PLACES = [
  { label: "Taman Tasik Titiwangsa, Kuala Lumpur", lat: 3.1789, lng: 101.7036 },
  { label: "KLCC Park, Kuala Lumpur", lat: 3.1554, lng: 101.7145 },
  { label: "Taman Tasik Perdana, Kuala Lumpur", lat: 3.1427, lng: 101.6847 },
  { label: "Bukit Kiara, Kuala Lumpur", lat: 3.1425, lng: 101.6316 },
  { label: "Village Park, Damansara Utama", lat: 3.1366, lng: 101.6213 },
] as const;
const FOOD = ["Nasi lemak ayam", "Teh tarik", "Roti canai set", "Mee goreng", "Kopi ais", "Char kuey teow", "Kuih set", "Milo ais", "Nasi kerabu", "Curry puff x4"];
const TRIP = ["Hotel night", "Grab ride", "Char kuey teow", "Ferry ticket", "Museum entry", "Cendol", "Souvenirs", "Train ticket", "Dinner by the beach", "Snorkelling trip"];
const SPEND = ["Groceries", "Grab ride", "Lunch", "Petrol", "Coffee", "Netflix", "Pharmacy", "Books", "Movie night", "Phone top-up", "Dinner out", "Parking"];

const BANK: [RegExp, readonly string[] | ((context: string) => readonly string[])][] = [
  [/exercise|lift|movement/, ["Bench press", "Squat", "Deadlift", "Overhead press", "Pull-ups", "Barbell row", "Lunges", "Plank", "Bicep curl", "Leg press"]],
  [/medic|pill|drug|tablet/, ["Metformin", "Vitamin D", "Amlodipine", "Omega-3", "Melatonin"]],
  [/(^| )time( |$)|time_of_day|slot/, ["8:00", "13:00", "19:00", "22:30"]],
  [/customer|client|buyer|guest/, ["Aisyah", "Mr Tan", "Kumar & Sons", "Siti Catering", "Lee Hardware", "Wei Ling", "Pn. Rosmah", "Daniel"]],
  [/payee|bill|biller|provider|subscription/, ["TNB electricity", "Unifi internet", "Phone plan", "Netflix", "Rent", "Water bill", "Car insurance"]],
  [/city|place|location|where|area/, ["George Town", "Batu Ferringhi", "Balik Pulau", "Ayer Itam", "Tanjung Bungah"]],
  [/todo|task|chore/, ["Send the invoice", "Book the dentist", "Renew road tax", "Reply to the landlord", "Pay the credit card", "Plan the team lunch", "Fix the tap", "Update CV"]],
  [/activity|plan/, ["Street art walk", "Penang Hill", "Night market", "Kek Lok Si", "Beach day", "Food tour", "Peranakan museum", "Botanic gardens"]],
  [/goal|jar|fund/, ["Japan trip", "House deposit", "New laptop", "Mum's birthday", "Emergency fund", "Wedding gift"]],
  [/plant/, ["Monstera", "Basil", "Snake plant", "Pothos", "Chilli", "Bougainvillea"]],
  [/habit/, ["Drink water", "Morning walk", "Read 20 pages", "Meditate", "Stretch"]],
  [/note|comment|remark|memo/, ["Felt strong", "Busy day", "Quick one", "With friends", "Rainy", "Good session", "Tired but done", "New personal best"]],
  [/merchant|shop|store|vendor/, ["Jaya Grocer", "Mydin", "Shopee", "7-Eleven", "Petronas", "Watsons", "Tealive"]],
  [/book/, ["Atomic Habits", "The Midnight Library", "Sapiens", "Project Hail Mary", "Educated", "The Psychology of Money", "Klara and the Sun", "Deep Work"]],
  [/author|writer/, ["James Clear", "Matt Haig", "Yuval Noah Harari", "Andy Weir", "Tara Westover", "Morgan Housel", "Kazuo Ishiguro", "Cal Newport"]],
  [/food|dish|meal/, ["Oats with banana", "Chicken rice", "Nasi lemak", "Salad bowl", "Fried noodles", "Apple", "Yoghurt", "Fish and rice", "Sandwich", "Soup"]],
  [/thing|asset|vehicle|equipment/, ["Car", "Aircon", "Motorbike", "Water filter", "Monstera", "Washing machine"]],
  [/job|service|maintenance|repair/, ["Oil change", "Aircon service", "Tyre check", "Replace filter", "Water the plants", "Battery check", "Deep clean", "Repot"]],
  [/item|product|what|name|title|description|desc/, (context) => (/trip|travel|holiday/.test(context) ? TRIP : /sale|shop|kedai|order|menu|stall/.test(context) ? FOOD : SPEND)],
];

function text(r: Rng, f: TemplateField, context: string, index: number): string | null {
  const w = `${f.key} ${f.label}`.toLowerCase();
  for (const [re, bank] of BANK) {
    if (!re.test(w)) continue;
    if (/note|comment|remark|memo/.test(w) && r.chance(0.35)) return null;
    return r.pick(typeof bank === "function" ? bank(context) : bank);
  }
  return `${f.label} ${index + 1}`;
}

// ---- select ----------------------------------------------------------------------------------------------------------

/** Earlier choices more often (1, 1/2, 1/3… roughly), so charts have a leader and a tail. */
function skewed(r: Rng, values: string[]): string {
  const weights = values.map((_, i) => 1 / Math.pow(i + 1, 0.9));
  let x = r.next() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < values.length; i++) {
    x -= weights[i];
    if (x <= 0) return values[i];
  }
  return values[values.length - 1];
}

/** `count` stages for a pipeline, shuffled: the first stage most often, each later one less, every one at least once. */
function pipeline(r: Rng, values: string[], count: number): string[] {
  const n = values.length;
  const total = (n * (n + 1)) / 2;
  const quota = values.map((_, i) => Math.max(1, Math.round(((n - i) / total) * count)));
  const deck = values.flatMap((v, i) => Array<string>(quota[i]).fill(v));
  while (deck.length < count) deck.push(values[0]);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(r.next() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/** A status: mostly finished for what is past, rarely a bad outcome, open (not finished) for today and later. */
function status(r: Rng, values: string[], past: boolean | null, today = false): string {
  const done = values.filter((v) => DONE.test(v));
  const bad = values.filter((v) => BAD.test(v));
  const open = values.filter((v) => !done.includes(v) && !bad.includes(v));
  // Today: about half done already (the morning dose taken, the evening one still due).
  if (today && done.length && r.chance(0.5)) return r.pick(done);
  if (past === true && done.length) {
    if (bad.length && r.chance(0.1)) return r.pick(bad);
    if (r.chance(0.75)) return r.pick(done);
  }
  // Every open state about as often (planned and booked), so a board has cards in each of its open columns.
  if (past === false && open.length) return r.pick(open);
  return skewed(r, values);
}

// ---- shapes: tables whose entries hang together ----------------------------------------------------------------------

/**
 * A table whose entries hang together: its own days (`offsets` from today, oldest first, one per entry) and, for each
 * entry, the values that go with each other (`fill`, over what the field rules gave it).
 */
type Shape = { offsets: number[]; fill: (row: SampleRow, index: number) => void };

const fieldBy = (c: TemplateCollection, type: TemplateField["type"] | TemplateField["type"][], re: RegExp) =>
  c.fields.find((f) => ([] as string[]).concat(type).includes(f.type) && re.test(words(f)));
/** The select's choice value `value` when it has one (a muscle group, a category), else undefined. */
const choiceOf = (f: TemplateField | undefined, value: string) => f?.options.choices?.find((ch) => ch.value === value)?.value;
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

/**
 * One exercise of a split: its name, the muscle group it is filed under, its weight twelve weeks ago and now (null for
 * bodyweight or cardio), the step plates go up by, and its usual reps.
 */
type Lift = [name: string, group: string, from: number | null, to: number | null, step: number, reps: number];
/** A four-day split by weekday (Monday 0): chest, back, legs, shoulders, and what a day off the plan trains. */
const SPLIT: Record<number, Lift[]> = {
  0: [
    ["Bench press", "chest", 45, 57.5, 2.5, 8],
    ["Incline dumbbell press", "chest", 16, 22, 2, 10],
    ["Cable fly", "chest", 10, 15, 2.5, 12],
    ["Tricep pushdown", "arms", 20, 27.5, 2.5, 12],
  ],
  1: [
    ["Lat pulldown", "back", 45, 55, 2.5, 10],
    ["Barbell row", "back", 40, 50, 2.5, 8],
    ["Pull-ups", "back", null, null, 1, 8],
    ["Bicep curl", "arms", 10, 14, 1, 10],
  ],
  3: [
    ["Squat", "legs", 60, 80, 2.5, 8],
    ["Leg press", "legs", 100, 130, 5, 10],
    ["Crunches", "abs", null, null, 1, 15],
  ],
  5: [
    ["Shoulder press", "shoulders", 14, 20, 2, 10],
    ["Lateral raise", "shoulders", 6, 9, 1, 12],
    ["Wrist curl", "arms", 8, 12, 1, 15],
  ],
};
/** Today off the plan: the day it stands in for. */
const SPLIT_DAY: Record<number, number> = { 0: 0, 1: 1, 2: 3, 3: 3, 4: 0, 5: 5, 6: 5 };
const TREADMILL: Lift = ["Treadmill", "cardio", null, null, 1, 0];

/**
 * A strength log (an exercise, its sets and a weight): twelve weeks of a four-day split, one entry per exercise, today a
 * session too; some weeks the leg day skipped and chest done twice, now and then a treadmill after. Weights climb from
 * their start to now in their plate steps, some days worked up to in a few sets ("45, 50, 55").
 */
function strengthShape(r: Rng, c: TemplateCollection, today: string): Shape | null {
  const exercise = fieldBy(c, "text", /exercise|lift|movement/);
  const sets = fieldBy(c, "number", /\bsets?\b/);
  const weight = fieldBy(c, "number", /weight|kg/);
  if (!exercise || !sets || !weight) return null;
  const reps = fieldBy(c, "number", /rep/);
  const minutes = fieldBy(c, "number", /min|duration/);
  const ramp = fieldBy(c, "text", /weights|per set/);
  const group = c.fields.find((f) => f.type === "select" && choiceOf(f, "chest"));
  const DAYS = 84;
  const plan: { offset: number; lift: Lift }[] = [];
  let skipLegs = false;
  for (let offset = 1 - DAYS; offset <= 0; offset++) {
    const day = addDays(today, offset);
    const wd = weekday(day);
    if (wd === 0) skipLegs = r.chance(0.45);
    let split = SPLIT[wd];
    // Legs skipped some weeks, and chest done again that Friday instead (now and then in other weeks too); another day
    // missed rarely. Today he trains.
    // The last three weeks kept up: four days each, a skipped leg day made up with chest.
    const lately = offset > -21;
    if (!split && wd === 4 && (lately ? skipLegs : r.chance(skipLegs ? 0.8 : 0.2))) split = SPLIT[0];
    if (offset === 0 && !split) split = SPLIT[SPLIT_DAY[wd]];
    if (!split || (offset < 0 && ((wd === 3 && skipLegs) || (!lately && r.chance(0.08))))) continue;
    for (const lift of split) plan.push({ offset, lift });
    if (r.chance(0.3)) plan.push({ offset, lift: TREADMILL });
  }
  return {
    offsets: plan.map((p) => p.offset),
    fill: (row, index) => {
      const { offset, lift } = plan[index];
      const [name, muscle, from, to, step, usual] = lift;
      row[exercise.key] = name;
      if (group) row[group.key] = choiceOf(group, muscle) ?? row[group.key];
      const cardio = muscle === "cardio";
      const n = cardio ? null : r.int(3, 5);
      row[sets.key] = n;
      if (reps) row[reps.key] = cardio ? null : Math.max(5, usual + r.pick([-2, 0, 0, 0, 2]));
      if (minutes) row[minutes.key] = cardio ? r.pick([15, 20, 20, 25]) : null;
      let top: number | null = null;
      if (from !== null && to !== null) {
        const t = (offset + DAYS - 1) / (DAYS - 1);
        // An off day now and then, a step below the trend.
        top = round(from + (to - from) * t - (r.chance(0.15) ? step : 0), step);
      }
      row[weight.key] = top;
      // Some days worked up to the top weight in two steps; most at one weight.
      if (ramp) row[ramp.key] = top !== null && n && r.chance(0.4) ? [top - 2 * step, top - step, ...Array<number>(n - 2).fill(top)].map(String).join(", ") : null;
    },
  };
}

/** An everyday spend: what, the category it is filed under, its usual price range, and how often it comes up. */
type Spend = [item: string, category: string, min: number, max: number, often: number];
const SPENDS: Spend[] = [
  ["Teh tarik", "food", 2.6, 3.2, 9],
  ["Roti canai", "food", 1.8, 2.5, 5],
  ["Nasi lemak", "food", 6.5, 9.5, 5],
  ["Lunch with colleagues", "food", 12, 18, 6],
  ["GrabFood", "food", 24, 35, 4],
  ["Kopi ais", "food", 3.2, 4.5, 3],
  ["Grab home", "transport", 14, 25, 4],
  ["Grab to the office", "transport", 12, 17, 2],
  ["Parking", "transport", 3, 6, 2],
  ["Shopee", "shopping", 25, 110, 2],
  ["Watsons", "personal_care", 15, 45, 1],
  ["Movie", "fun", 18, 26, 1],
  ["Cafe brunch", "food", 25, 40, 1],
];
/** Paid once a month, on its day. */
const MONTHLY: [item: string, category: string, amount: number, day: number][] = [
  ["Room rent", "bills", 700, 1],
  ["PTPTN", "bills", 200, 3],
  ["Phone plan", "bills", 58, 5],
  ["To Mum and Dad", "family", 300, 26],
];
const FRIENDS = ["Mei", "Hafiz", "Wei", "Sharmila", "Danial"];

/**
 * A spending log (what, an amount, a category with food and transport): two months of a young Kuala Lumpur worker's
 * spends, two to four a day picked by how often each comes up, each at its own price and category, the monthly bills on
 * their day, and every week or so a dinner split with friends (one's own share as the amount, the rest owed by them).
 * Not a trip's or a shop's.
 */
function spendShape(r: Rng, c: TemplateCollection, today: string, context: string): Shape | null {
  if (/trip|travel|holiday|sale|shop|kedai|order|stall|event/.test(context)) return null;
  const category = c.fields.find((f) => f.type === "select" && choiceOf(f, "food") && choiceOf(f, "transport"));
  const item = fieldBy(c, "text", /item|what|desc/);
  const amount = c.fields.find((f) => f.type === "currency" && !/owe|lent|budget|target|limit/.test(words(f)));
  if (!category || !item || !amount) return null;
  const owed = c.fields.find((f) => f !== amount && f.type === "currency" && /owe|lent/.test(words(f)));
  const owedBy = fieldBy(c, "text", /owe|who/);
  const note = fieldBy(c, "text", /note|comment|remark|memo/);
  type Planned = { offset: number; item: string; category: string; amount: number; owed?: number; by?: string };
  const plan: Planned[] = [];
  const total = SPENDS.reduce((sum, sp) => sum + sp[4], 0);
  const pickSpend = () => {
    let x = r.next() * total;
    for (const sp of SPENDS) if ((x -= sp[4]) <= 0) return sp;
    return SPENDS[0];
  };
  for (let offset = -59; offset <= 0; offset++) {
    const day = addDays(today, offset);
    for (const [name, cat, price, dom] of MONTHLY) if (Number(day.slice(8, 10)) === dom) plan.push({ offset, item: name, category: cat, amount: price });
    const n = offset === 0 ? 2 : r.int(2, 4);
    for (let k = 0; k < n; k++) {
      const [name, cat, min, max] = pickSpend();
      plan.push({ offset, item: name, category: cat, amount: round(r.between(min, max), name === "Shopee" ? 1 : 0.1) });
    }
    if (offset < 0 && r.chance(0.14)) {
      const people = r.int(3, 5);
      const bill = round(r.between(80, 150), 1);
      const share = round(bill / people, 0.01);
      const others = [...FRIENDS].sort(() => r.next() - 0.5).slice(0, people - 1);
      plan.push({ offset, item: "Dinner with friends", category: "food", amount: share, owed: round(bill - share, 0.01), by: others.join(", ") });
    }
  }
  return {
    offsets: plan.map((p) => p.offset),
    fill: (row, index) => {
      const p = plan[index];
      row[item.key] = p.item;
      row[category.key] = choiceOf(category, p.category) ?? choiceOf(category, "other") ?? row[category.key];
      row[amount.key] = p.amount;
      if (owed) row[owed.key] = p.owed ?? null;
      if (owedBy) row[owedBy.key] = p.by ?? null;
      if (note) row[note.key] = p.by ? "I paid, split the bill" : r.chance(0.08) ? r.pick(["Payday treat", "Rainy, took a Grab", "Sale"]) : null;
    },
  };
}

/**
 * A log of money coming in (its table's words say income, money in or salary; an amount and where it came from): the
 * salary on the 25th of each month, and a freelance job now and then.
 */
function incomeShape(r: Rng, c: TemplateCollection, today: string, context: string): Shape | null {
  if (!/income|money in|salary|earning/.test(context)) return null;
  const amount = c.fields.find((f) => f.type === "currency");
  const source = fieldBy(c, "text", /source|what|from|item|name/);
  if (!amount || !source) return null;
  const note = fieldBy(c, "text", /note|comment|remark|memo/);
  const plan: { offset: number; source: string; amount: number }[] = [];
  for (let offset = -59; offset <= 0; offset++) {
    const day = addDays(today, offset);
    if (day.endsWith("-25")) plan.push({ offset, source: "Salary", amount: 3300 });
    if (r.chance(0.03)) plan.push({ offset, source: "Freelance design job", amount: round(r.between(300, 600), 50) });
  }
  return {
    offsets: plan.map((p) => p.offset),
    fill: (row, index) => {
      row[source.key] = plan[index].source;
      row[amount.key] = plan[index].amount;
      if (note) row[note.key] = null;
    },
  };
}

/** Life admin: bills, renewals, appointments, errands. */
const LIFE_ADMIN = [
  "Renew road tax",
  "Book a haircut",
  "Renew passport",
  "Pay the credit card",
  "Reply to the wedding invite",
  "Book the dentist",
  "Return the Shopee parcel",
  "Collect Mum's prescription",
  "Call the aircon guy",
  "Send the car for service",
  "Buy a farewell gift for Mei",
  "Renew car insurance",
  "Email the landlord",
  "Buy cat food",
  "Change the water filter",
  "Fix the wardrobe door",
  "Do e-Filing",
  "Cancel the old gym membership",
  "Frame the wedding photos",
];
/** Done again every month. */
const MONTHLY_TASKS = ["Pay TNB", "Pay Unifi", "Top up the phone"];
/** Said once already done, so done the day they were said. */
const DONE_TASKS = ["Call the bank", "Pay the parking summons", "Buy Mum's birthday cake"];

/**
 * A to-do list (a done flag over a planned date): about thirty tasks over the month before and the three weeks after
 * today, mostly done when past (done on the day, or a day before), a few still open (overdue), open from today on,
 * and three with no date at all. One-off tasks are each their own; the monthly bills come back done.
 */
function todoShape(r: Rng, c: TemplateCollection, main: TemplateField | undefined, today: string): Shape | null {
  const done = c.fields.find((f) => f.type === "boolean" && /^(done|completed)$/.test(f.key));
  if (!done || !main || main.options.defaultNow) return null;
  const title = fieldBy(c, "text", /title|task|todo|what/);
  const note = fieldBy(c, "text", /note|comment|remark|memo/);
  const doneAt = c.fields.find((f) => f !== main && (f.type === "date" || f.type === "datetime") && /done|complete|finish/.test(words(f)));
  type Planned = { offset: number; undated: boolean; done: boolean; title: string };
  const plan: Planned[] = [];
  const tasks = [...LIFE_ADMIN].sort(() => r.next() - 0.5);
  let next = 0;
  const oneOff = () => tasks[next++ % tasks.length];
  // The month behind, spread evenly: most done, the monthly bills always.
  for (let k = 0; k < 12; k++) {
    const offset = -(1 + Math.floor(k * 2.4) + r.int(0, 1));
    plan.push({ offset, undated: false, done: k < 4 || r.chance(0.75), title: k < 4 ? MONTHLY_TASKS[k % 2] : oneOff() });
  }
  // Things said once done, over the last few days.
  for (const [k, done] of DONE_TASKS.entries()) plan.push({ offset: -k, undated: false, done: true, title: done });
  for (let k = 0; k < 3; k++) plan.push({ offset: 0, undated: false, done: k === 0, title: k === 0 ? MONTHLY_TASKS[2] : oneOff() });
  for (let k = 0; k < 5; k++) plan.push({ offset: r.int(1, 21), undated: false, done: false, title: oneOff() });
  for (let k = 0; k < 3; k++) plan.push({ offset: 0, undated: true, done: false, title: oneOff() });
  plan.sort((a, b) => a.offset - b.offset);
  return {
    offsets: plan.map((p) => p.offset),
    fill: (row, index) => {
      const p = plan[index];
      if (title) row[title.key] = p.title;
      if (note) row[note.key] = r.chance(0.15) ? r.pick(["Bring the receipt", "Ask for a quote", "Before the 25th", "Check the price first"]) : null;
      if (p.undated) row[main.key] = null;
      row[done.key] = p.done;
      if (doneAt) {
        if (!p.done) row[doneAt.key] = null;
        else {
          const day = addDays(today, Math.min(0, p.offset - (r.chance(0.3) ? 1 : 0)));
          row[doneAt.key] = doneAt.type === "date" ? day : `${day}T${pad(r.int(8, offsetHour(p.offset)))}:${pad(r.pick([5, 20, 35, 50]))}:00+08:00`;
        }
      }
    },
  };
}
/** The latest hour a to-do done on its day was done at: today, not later than the morning the preview is drawn. */
const offsetHour = (offset: number) => (offset === 0 ? 9 : 21);

// ---- rows ------------------------------------------------------------------------------------------------------------

/** The date field an entry is filed by (like pickDateFieldKey): the one that defaults to now, else the first. */
function mainDateField(c: TemplateCollection): TemplateField | undefined {
  const dates = c.fields.filter((f) => f.type === "date" || f.type === "datetime");
  return dates.find((f) => f.options.defaultNow) ?? dates[0];
}

/** Hour of day an entry happens, shaped by what the app is for. */
function hour(r: Rng, context: string): number {
  if (/gym|workout|run|exercise|training/.test(context)) return r.chance(0.55) ? r.int(17, 21) : r.int(6, 8);
  if (/sale|shop|kedai|order|stall/.test(context)) return r.chance(0.45) ? r.int(11, 14) : r.int(8, 21);
  if (/pill|dose|med/.test(context)) return r.pick([8, 8, 13, 19, 22]);
  return r.int(7, 22);
}

function sampleCollection(spec: Pick<TemplateSpec, "app">, c: TemplateCollection, today: string): SampleRow[] {
  const r = rng(hash(`${spec.app.slug}/${c.key}`));
  const context = `${spec.app.name} ${spec.app.slug} ${c.key} ${c.label}`.toLowerCase();
  const main = mainDateField(c);
  const logged = !!main?.options.defaultNow;
  const shop = logged && /sale|shop|kedai|stall/.test(context);
  const planned = !!main && !logged && PLANNED.test(`${main.key} ${main.label}`.toLowerCase());

  // Day offsets from today (negative = past), oldest first: a shaped table's own, else by the rate below.
  const shape =
    (logged && (strengthShape(r, c, today) ?? spendShape(r, c, today, context) ?? incomeShape(r, c, today, context))) ||
    (!logged && todoShape(r, c, main, today)) ||
    null;
  let offsets: number[];
  if (shape) offsets = shape.offsets;
  else if (logged) {
    // A steady rate over the 60 days, each day a little above or below it, so every week and month holds about as
    // many entries as the one before. One at least on each of the six days before today (a streak, a week kept up);
    // earlier, the odd day off.
    // today a couple, or most of a shop's day so far.
    const rate = shop ? r.between(10, 16) : r.between(0.8, 1.5);
    offsets = [];
    for (let day = -59; day <= 0; day++) {
      // Before the last week, now and then a day off (not for a shop), made up for on the other days.
      const off = !shop && day < -6 && r.chance(0.25);
      const n = day === 0 ? (shop ? Math.round(rate * 0.8) : 2) : off ? 0 : Math.max(day >= -6 ? 1 : 0, Math.round((shop || day >= -6 ? rate : rate / 0.75) * r.between(0.6, 1.4)));
      for (let k = 0; k < n; k++) offsets.push(day);
    }
  } else {
    offsets = Array.from({ length: r.int(8, 20) }, () => (planned ? r.int(-40, 25) : -r.int(1, 59))).sort((a, b) => a - b);
  }
  const count = offsets.length;
  // Where each field's values fall in their range: the golden-ratio sequence from a per-field start, so the entries
  // of any week cover the range evenly instead of clumping by chance.
  const spread = (f: TemplateField, index: number) => (((hash(f.key) / 4294967296 + index * 0.6180339887) % 1) * 0.9 + r.next() * 0.1);

  const target = c.fields.find((f) => (f.type === "currency" || f.type === "number") && /target|goal|limit/.test(words(f)));
  const progress = c.fields.find((f) => f !== target && (f.type === "currency" || f.type === "number") && /saved|current|progress|so_far/.test(words(f)));

  // A pipeline's stages, dealt out so each later stage has fewer entries (shares L, L-1 … 1) and every stage has one.
  const stages = new Map(
    c.fields
      .filter((f) => f.type === "select" && PIPELINE.test(words(f)) && (f.options.choices ?? []).length > 0)
      .map((f) => [f.key, pipeline(r, (f.options.choices ?? []).map((ch) => ch.value), count)]),
  );

  return offsets.map((offset, index) => {
    const day = addDays(today, offset);
    const row: SampleRow = {};
    const past = main ? offset < 0 : null;
    for (const f of c.fields) {
      switch (f.type) {
        case "date":
          row[f.key] = f === main ? day : addDays(day, PLANNED.test(words(f)) ? r.int(1, 30) : -r.int(0, 5));
          break;
        case "datetime": {
          const d = f === main ? day : addDays(day, PLANNED.test(words(f)) ? r.int(1, 30) : 0);
          row[f.key] = `${d}T${pad(hour(r, context))}:${pad(r.pick([0, 5, 10, 15, 20, 30, 40, 45, 50]))}:00+08:00`;
          break;
        }
        case "select": {
          const values = (f.options.choices ?? []).map((ch) => ch.value);
          if (values.length === 0) row[f.key] = null;
          else if (stages.has(f.key)) row[f.key] = stages.get(f.key)![index];
          else row[f.key] = STATUS.test(words(f)) ? status(r, values, past, !!main && offset === 0) : skewed(r, values);
          break;
        }
        case "boolean":
          row[f.key] = r.chance(DONE.test(f.key) || /done|taken|paid|complete/.test(words(f)) ? 0.75 : 0.5);
          break;
        case "currency":
          row[f.key] = amount(r, currencyRange(f, context), spread(f, index));
          break;
        case "number": {
          const range = numberRange(f, context);
          // Body weight drifts down over the two months, with day-to-day noise.
          if (range.drift) row[f.key] = round(75 - (offset / 60) * 3 + r.between(-0.6, 0.6), range.step);
          else row[f.key] = range.step >= 1 && range.max <= 30 ? r.int(range.min, range.max) : amount(r, range, spread(f, index));
          break;
        }
        case "text":
          row[f.key] = text(r, f, context, index);
          break;
        case "location":
          row[f.key] = { ...r.pick(SAMPLE_PLACES) };
          break;
      }
    }
    // A savings jar holds part of its target (now and then a full one).
    if (target && progress && typeof row[target.key] === "number") {
      const tgt = row[target.key] as number;
      row[progress.key] = round(tgt * Math.min(1, r.between(0.15, 1.1)), progress.type === "currency" ? 10 : 1);
    }
    shape?.fill(row, index);
    return row;
  });
}

/**
 * Sample entries for every table of a spec, keyed by collection key, oldest first. Values are what a record stores
 * (records.data): date "YYYY-MM-DD", datetime ISO with +08:00, select the choice value, numbers as numbers.
 */
export function sampleRecords(spec: Pick<TemplateSpec, "app" | "collections">, today: Date | string): Record<string, SampleRow[]> {
  const day = dayOf(today);
  return Object.fromEntries(spec.collections.map((c) => [c.key, sampleCollection(spec, c, day)]));
}
