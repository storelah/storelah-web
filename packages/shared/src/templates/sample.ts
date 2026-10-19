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
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(today);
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
  if (/body|weigh_in|bodyweight/.test(w) || (/weight/.test(w) && /weigh|body/.test(context)))
    return { min: 60, max: 85, step: 0.1, drift: true };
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
  if (/value|deal|quote|order|invoice/.test(w) || /order|catering|invoice|deal/.test(context))
    return { min: 80, max: 2500, step: 10 };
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
const FOOD = [
  "Nasi lemak ayam",
  "Teh tarik",
  "Roti canai set",
  "Mee goreng",
  "Kopi ais",
  "Char kuey teow",
  "Kuih set",
  "Milo ais",
  "Nasi kerabu",
  "Curry puff x4",
];
const TRIP = [
  "Hotel night",
  "Grab ride",
  "Char kuey teow",
  "Ferry ticket",
  "Museum entry",
  "Cendol",
  "Souvenirs",
  "Train ticket",
  "Dinner by the beach",
  "Snorkelling trip",
];
const SPEND = [
  "Groceries",
  "Grab ride",
  "Lunch",
  "Petrol",
  "Coffee",
  "Netflix",
  "Pharmacy",
  "Books",
  "Movie night",
  "Phone top-up",
  "Dinner out",
  "Parking",
];

const BANK: [RegExp, readonly string[] | ((context: string) => readonly string[])][] = [
  [
    /exercise|lift|movement/,
    [
      "Bench press",
      "Squat",
      "Deadlift",
      "Overhead press",
      "Pull-ups",
      "Barbell row",
      "Lunges",
      "Plank",
      "Bicep curl",
      "Leg press",
    ],
  ],
  [/medic|pill|drug|tablet/, ["Metformin", "Vitamin D", "Amlodipine", "Omega-3", "Melatonin"]],
  [/(^| )time( |$)|time_of_day|slot/, ["8:00", "13:00", "19:00", "22:30"]],
  [
    /customer|client|buyer|guest/,
    ["Aisyah", "Mr Tan", "Kumar & Sons", "Siti Catering", "Lee Hardware", "Wei Ling", "Pn. Rosmah", "Daniel"],
  ],
  [
    /payee|bill|biller|provider|subscription/,
    ["TNB electricity", "Unifi internet", "Phone plan", "Netflix", "Rent", "Water bill", "Car insurance"],
  ],
  [/city|place|location|where|area/, ["George Town", "Batu Ferringhi", "Balik Pulau", "Ayer Itam", "Tanjung Bungah"]],
  [
    /todo|task|chore/,
    [
      "Send the invoice",
      "Book the dentist",
      "Renew road tax",
      "Reply to the landlord",
      "Pay the credit card",
      "Plan the team lunch",
      "Fix the tap",
      "Update CV",
    ],
  ],
  [
    /activity|plan/,
    [
      "Street art walk",
      "Penang Hill",
      "Night market",
      "Kek Lok Si",
      "Beach day",
      "Food tour",
      "Peranakan museum",
      "Botanic gardens",
    ],
  ],
  [/goal|jar|fund/, ["Japan trip", "House deposit", "New laptop", "Mum's birthday", "Emergency fund", "Wedding gift"]],
  [/plant/, ["Monstera", "Basil", "Snake plant", "Pothos", "Chilli", "Bougainvillea"]],
  [/habit/, ["Drink water", "Morning walk", "Read 20 pages", "Meditate", "Stretch"]],
  [
    /note|comment|remark|memo/,
    [
      "Felt strong",
      "Busy day",
      "Quick one",
      "With friends",
      "Rainy",
      "Good session",
      "Tired but done",
      "New personal best",
    ],
  ],
  [/merchant|shop|store|vendor/, ["Jaya Grocer", "Mydin", "Shopee", "7-Eleven", "Petronas", "Watsons", "Tealive"]],
  [
    /book/,
    [
      "Atomic Habits",
      "The Midnight Library",
      "Sapiens",
      "Project Hail Mary",
      "Educated",
      "The Psychology of Money",
      "Klara and the Sun",
      "Deep Work",
    ],
  ],
  [
    /author|writer/,
    [
      "James Clear",
      "Matt Haig",
      "Yuval Noah Harari",
      "Andy Weir",
      "Tara Westover",
      "Morgan Housel",
      "Kazuo Ishiguro",
      "Cal Newport",
    ],
  ],
  [
    /food|dish|meal/,
    [
      "Oats with banana",
      "Chicken rice",
      "Nasi lemak",
      "Salad bowl",
      "Fried noodles",
      "Apple",
      "Yoghurt",
      "Fish and rice",
      "Sandwich",
      "Soup",
    ],
  ],
  [/thing|asset|vehicle|equipment/, ["Car", "Aircon", "Motorbike", "Water filter", "Monstera", "Washing machine"]],
  [
    /job|service|maintenance|repair/,
    [
      "Oil change",
      "Aircon service",
      "Tyre check",
      "Replace filter",
      "Water the plants",
      "Battery check",
      "Deep clean",
      "Repot",
    ],
  ],
  [
    /item|product|what|name|title|description|desc/,
    (context) =>
      /trip|travel|holiday/.test(context) ? TRIP : /sale|shop|kedai|order|menu|stall/.test(context) ? FOOD : SPEND,
  ],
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

  // Day offsets from today (negative = past), oldest first.
  let offsets: number[];
  if (logged) {
    // A steady rate over the 60 days, each day a little above or below it, so every week and month holds about as
    // many entries as the one before. One at least on each of the six days before today (a streak, a week kept up);
    // earlier, the odd day off.
    // today a couple, or most of a shop's day so far.
    const rate = shop ? r.between(10, 16) : r.between(0.8, 1.5);
    offsets = [];
    for (let day = -59; day <= 0; day++) {
      // Before the last week, now and then a day off (not for a shop), made up for on the other days.
      const off = !shop && day < -6 && r.chance(0.25);
      const n =
        day === 0
          ? shop
            ? Math.round(rate * 0.8)
            : 2
          : off
            ? 0
            : Math.max(day >= -6 ? 1 : 0, Math.round((shop || day >= -6 ? rate : rate / 0.75) * r.between(0.6, 1.4)));
      for (let k = 0; k < n; k++) offsets.push(day);
    }
  } else {
    offsets = Array.from({ length: r.int(8, 20) }, () => (planned ? r.int(-40, 25) : -r.int(1, 59))).sort(
      (a, b) => a - b,
    );
  }
  const count = offsets.length;
  // Where each field's values fall in their range: the golden-ratio sequence from a per-field start, so the entries
  // of any week cover the range evenly instead of clumping by chance.
  const spread = (f: TemplateField, index: number) =>
    ((hash(f.key) / 4294967296 + index * 0.6180339887) % 1) * 0.9 + r.next() * 0.1;

  const target = c.fields.find(
    (f) => (f.type === "currency" || f.type === "number") && /target|goal|limit/.test(words(f)),
  );
  const progress = c.fields.find(
    (f) =>
      f !== target && (f.type === "currency" || f.type === "number") && /saved|current|progress|so_far/.test(words(f)),
  );

  // A pipeline's stages, dealt out so each later stage has fewer entries (shares L, L-1 … 1) and every stage has one.
  const stages = new Map(
    c.fields
      .filter((f) => f.type === "select" && PIPELINE.test(words(f)) && (f.options.choices ?? []).length > 0)
      .map((f) => [
        f.key,
        pipeline(
          r,
          (f.options.choices ?? []).map((ch) => ch.value),
          count,
        ),
      ]),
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
          else
            row[f.key] =
              range.step >= 1 && range.max <= 30 ? r.int(range.min, range.max) : amount(r, range, spread(f, index));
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
    return row;
  });
}

/**
 * Sample entries for every table of a spec, keyed by collection key, oldest first. Values are what a record stores
 * (records.data): date "YYYY-MM-DD", datetime ISO with +08:00, select the choice value, numbers as numbers.
 */
export function sampleRecords(
  spec: Pick<TemplateSpec, "app" | "collections">,
  today: Date | string,
): Record<string, SampleRow[]> {
  const day = dayOf(today);
  return Object.fromEntries(spec.collections.map((c) => [c.key, sampleCollection(spec, c, day)]));
}
