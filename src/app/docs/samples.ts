/**
 * Sample data for the non-generative demos: collections and query results shaped exactly like what the
 * renderer components receive from the database, so the demos draw with the real components.
 */
import type { CollectionWithFields } from "@/lib/apps";
import type { Field, FieldOptions } from "@/lib/db/schema";
import type { CalendarDay, CustomResult, TableRow } from "@/lib/records";
import type { CustomConfig } from "@/lib/registry/custom";

const CREATED = new Date("2026-10-01T00:00:00Z");

function collection(key: string, label: string, dateFieldKey: string | null, fields: [string, string, Field["type"], FieldOptions?][]): CollectionWithFields {
  const id = `demo-${key}`;
  return {
    id,
    tenantId: "demo",
    appId: "demo",
    key,
    label,
    description: "",
    dateFieldKey,
    position: 0,
    createdAt: CREATED,
    fields: fields.map(([fkey, flabel, type, options = {}], position) => ({
      id: `${id}-${fkey}`,
      tenantId: "demo",
      collectionId: id,
      key: fkey,
      label: flabel,
      type,
      required: false,
      options,
      description: "",
      position,
    })),
  };
}

export const EXPENSES = collection("expenses", "Expenses", "date", [
  ["item", "Item", "text"],
  ["amount", "Amount", "currency", { currency: "MYR" }],
  [
    "category",
    "Category",
    "select",
    {
      choices: [
        { value: "food", label: "Food" },
        { value: "transport", label: "Transport" },
        { value: "bills", label: "Bills" },
        { value: "fun", label: "Fun" },
      ],
    },
  ],
  ["date", "Date", "date"],
]);

export const GOALS = collection("goals", "Savings goals", null, [
  ["goal", "Goal", "text"],
  ["saved", "Saved", "currency", { currency: "MYR" }],
  ["target", "Target", "currency", { currency: "MYR" }],
]);

const ENTRIES: Record<string, unknown>[] = [
  { item: "Nasi lemak", amount: 8.5, category: "food", date: "2026-10-02" },
  { item: "Grab to office", amount: 14, category: "transport", date: "2026-10-02" },
  { item: "Electricity", amount: 126.4, category: "bills", date: "2026-10-01" },
  { item: "Cinema", amount: 36, category: "fun", date: "2026-09-28" },
  { item: "Groceries", amount: 92.3, category: "food", date: "2026-09-27" },
];

export const TABLE_ROWS: TableRow[] = ENTRIES.map((data, i) => ({ id: `demo-${i}`, seq: ENTRIES.length - i, data, source: i % 2 ? "voice" : "form" }));

export const BY_CATEGORY = [
  { label: "Bills", value: 126.4 },
  { label: "Food", value: 100.8 },
  { label: "Fun", value: 36 },
  { label: "Transport", value: 14 },
];

export const BY_WEEK = [
  { label: "1 Sep", value: 310 },
  { label: "8 Sep", value: 262 },
  { label: "15 Sep", value: 405 },
  { label: "22 Sep", value: 288 },
  { label: "29 Sep", value: 341 },
];

/** Calendar days of the month that holds `today` (YYYY-MM-DD), for the agenda style. */
export function calendarDays(today: string): CalendarDay[] {
  const month = today.slice(0, 7);
  return [
    { day: `${month}-02`, count: 2, value: 2, titles: ["Nasi lemak", "Grab to office"] },
    { day: `${month}-05`, count: 1, value: 1, titles: ["Electricity"] },
    { day: `${month}-11`, count: 3, value: 3, titles: ["Cinema", "Groceries"] },
  ];
}

/**
 * A whole month of days for the heatmap style: `value` is the entries per day (count) or the day's spending (sum).
 * Deterministic, with quiet days, busy weekends and a few empty days.
 */
export function heatDays(today: string, by: "count" | "sum"): CalendarDay[] {
  const [y, m] = today.split("-").map(Number);
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: CalendarDay[] = [];
  for (let d = 1; d <= length; d++) {
    const count = (d * 7) % 11 === 3 ? 0 : 1 + ((d * 5) % 4) + (d % 7 === 5 || d % 7 === 6 ? 2 : 0);
    if (count === 0) continue;
    const spent = Math.round(count * (14 + ((d * 37) % 60)) * 100) / 100;
    out.push({ day: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, count, value: by === "sum" ? spent : count, titles: [] });
  }
  return out;
}

/** Query results for the block-view demos, by query name. */
export const VIEW_DATA: Record<string, CustomResult> = {
  spent: { kind: "value", value: 1240 },
  entries: { kind: "value", value: 38 },
  by_category: { kind: "series", points: BY_CATEGORY },
  by_week: { kind: "series", points: BY_WEEK },
  recent: { kind: "rows", rows: ENTRIES },
  goals: {
    kind: "rows",
    rows: [
      { goal: "Japan trip", saved: 6800, target: 8000 },
      { goal: "Emergency fund", saved: 7500, target: 10000 },
      { goal: "New laptop", saved: 1200, target: 4500 },
    ],
  },
};

const SPENT = { name: "spent", kind: "value", aggregate: "sum", field: "amount", period: "month" } as const;
const ENTRIES_Q = { name: "entries", kind: "value", aggregate: "count", period: "month" } as const;
const BY_CATEGORY_Q = { name: "by_category", kind: "series", aggregate: "sum", field: "amount", groupBy: { field: "category", bucket: "value" } } as const;
const BY_WEEK_Q = { name: "by_week", kind: "series", aggregate: "sum", field: "amount", groupBy: { field: "date", bucket: "week" } } as const;
const RECENT_Q = { name: "recent", kind: "rows", limit: 8 } as const;
const OVER = { value: { query: "spent" }, op: "gt", than: { number: 1200 } } as const;

type Variant = { name: string; what: string; config: CustomConfig; collection?: CollectionWithFields };
/** One block of the block-view vocabulary, with its named variants. `cols`: variants side by side on a wide screen. */
export type BlockDoc = { id: string; note: string; cols: 1 | 2; variants: Variant[] };

/** A block view on the expenses table with only the given queries and blocks. */
const view = (queries: CustomConfig["queries"], blocks: CustomConfig["blocks"], look?: CustomConfig["look"]): CustomConfig => ({
  collection: "expenses",
  wide: false,
  ...(look ? { look } : {}),
  queries: [...queries],
  blocks: [...blocks],
});

export const BLOCKS: BlockDoc[] = [
  {
    id: "block-hero",
    note: "The one number the view is about, drawn large. At most one, first.",
    cols: 1,
    variants: [
      { name: "Number", what: "The value and a caption.", config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", caption: "Spent this month" }]) },
      {
        name: "Full",
        what: "With an icon, an eyebrow line above and a verdict in the corner.",
        config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", icon: "wallet", eyebrow: "{today}", aside: "On track", caption: "Spent this month" }]),
      },
    ],
  },
  {
    id: "block-stat",
    note: "A headline number with a label. Consecutive stats sit side by side.",
    cols: 2,
    variants: [
      { name: "Single", what: "One number, with an icon and a line under it.", config: view([SPENT], [{ type: "stat", label: "Spent", value: { query: "spent" }, format: "auto", icon: "wallet", sub: "this month" }]) },
      {
        name: "Side by side",
        what: "Two or three stats in a row.",
        config: view(
          [SPENT, ENTRIES_Q],
          [
            { type: "stat", label: "Spent", value: { query: "spent" }, format: "auto" },
            { type: "stat", label: "Entries", value: { query: "entries" }, format: "number" },
          ],
        ),
      },
    ],
  },
  {
    id: "block-progress",
    note: "Progress toward a target: a value and a max, each a number, a query or a field.",
    cols: 2,
    variants: [
      { name: "Bar", what: "A horizontal track.", config: view([SPENT], [{ type: "progress", label: "Monthly budget", value: { query: "spent" }, max: { number: 1500 }, style: "bar", format: "currency" }]) },
      { name: "Ring", what: "A circle, for a few headline goals.", config: view([SPENT], [{ type: "progress", label: "Monthly budget", value: { query: "spent" }, max: { number: 1500 }, style: "ring", format: "currency" }]) },
    ],
  },
  {
    id: "block-badge",
    note: "A short label in a tone: neutral, ok, warn or bad.",
    cols: 2,
    variants: [
      {
        name: "Tones",
        what: "The four tones.",
        config: view(
          [],
          [
            { type: "badge", text: "Neutral", tone: "neutral" },
            { type: "badge", text: "On track", tone: "ok" },
            { type: "badge", text: "Close to the limit", tone: "warn" },
            { type: "badge", text: "Over budget", tone: "bad" },
          ],
        ),
      },
      {
        name: "Conditional",
        what: "Shown only while its condition holds; here, spending over RM 1,200.",
        config: view([SPENT], [{ type: "text", text: "Spent {spent} this month.", muted: true }, { type: "badge", text: "Over RM 1,200", tone: "warn", when: OVER }]),
      },
    ],
  },
  {
    id: "block-icon",
    note: "An icon from a fixed set of 38, in a round chip coloured by tone.",
    cols: 1,
    variants: [
      { name: "Chip", what: "One icon in a tone.", config: view([], [{ type: "icon", icon: "piggy_bank", tone: "ok" }]) },
      {
        name: "Per entry",
        what: "Inside a repeat, cases pick the icon and tone from each entry's fields.",
        config: view(
          [RECENT_Q],
          [
            {
              type: "repeat",
              rows: "recent",
              columns: 4,
              layout: "strip",
              items: [
                { type: "text", text: "{item}", muted: true },
                {
                  type: "icon",
                  icon: "receipt",
                  cases: [
                    { field: "category", equals: "food", icon: "food", tone: "ok" },
                    { field: "category", equals: "transport", icon: "car" },
                    { field: "category", equals: "bills", icon: "invoice", tone: "warn" },
                    { field: "category", equals: "fun", icon: "star", tone: "bad" },
                  ],
                },
              ],
            },
          ],
        ),
      },
    ],
  },
  {
    id: "block-bars",
    note: "Ranked horizontal bars over a grouped query, largest first.",
    cols: 1,
    variants: [{ name: "Ranked", what: "Spending by category.", config: view([BY_CATEGORY_Q], [{ type: "bars", title: "By category", series: "by_category", format: "auto" }]) }],
  },
  {
    id: "block-chart",
    note: "A chart over a grouped query, inside the view.",
    cols: 2,
    variants: [
      { name: "Bar", what: "Categories or periods side by side.", config: view([BY_CATEGORY_Q], [{ type: "chart", title: "By category", kind: "bar", series: "by_category" }]) },
      { name: "Line", what: "A trend over days, weeks or months.", config: view([BY_WEEK_Q], [{ type: "chart", title: "By week", kind: "line", series: "by_week" }]) },
      { name: "Pie", what: "Shares of a whole.", config: view([BY_CATEGORY_Q], [{ type: "chart", title: "Share", kind: "pie", series: "by_category" }]) },
    ],
  },
  {
    id: "block-text",
    note: "Words in the person's language, with {placeholders} for numbers, fields and {today}.",
    cols: 2,
    variants: [
      {
        name: "Heading and text",
        what: "A heading, a sentence with a number in it, and a muted line.",
        config: view([SPENT], [{ type: "heading", text: "This month" }, { type: "text", text: "You have spent {spent} so far." }, { type: "text", text: "Updated {today}", muted: true }]),
      },
      { name: "Divider", what: "A hairline between parts.", config: view([], [{ type: "text", text: "Above the line" }, { type: "divider" }, { type: "text", text: "Below the line" }]) },
    ],
  },
  {
    id: "block-repeat",
    note: "Draws its items (heading, text, stat, progress, badge, icon) once per entry of a rows query.",
    cols: 1,
    variants: [
      {
        name: "Grid",
        what: "Cards in 1 to 4 columns; here a ring per savings goal.",
        collection: GOALS,
        config: {
          collection: "goals",
          wide: false,
          queries: [{ name: "goals", kind: "rows", limit: 6 }],
          blocks: [
            {
              type: "repeat",
              rows: "goals",
              columns: 3,
              items: [
                { type: "heading", text: "{goal}" },
                { type: "progress", label: "Saved", value: { field: "saved" }, max: { field: "target" }, style: "ring", format: "auto" },
              ],
            },
          ],
        },
      },
      {
        name: "Strip",
        what: "Small tiles in a row that scrolls sideways, like an hourly forecast.",
        config: view(
          [RECENT_Q],
          [
            {
              type: "repeat",
              rows: "recent",
              columns: 4,
              layout: "strip",
              items: [
                { type: "text", text: "{item}", muted: true },
                { type: "stat", label: "", value: { field: "amount" }, format: "auto" },
              ],
            },
          ],
        ),
      },
    ],
  },
  {
    id: "block-look",
    note: "How the whole view looks, set once per view.",
    cols: 1,
    variants: [
      { name: "Plain", what: "A white card like the rest of the page.", config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", icon: "wallet", caption: "Spent this month" }], { style: "plain" }) },
      {
        name: "Hero",
        what: "Filled with a strong colour (blue, green, yellow, red, purple or ink) and white text.",
        config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", icon: "wallet", aside: "On track", caption: "Spent this month" }], { style: "hero", color: "green" }),
      },
      {
        name: "Hero with graphs · ink",
        what: "Charts and ranked bars on a coloured view sit on a glass well: a white tint of the fill, with white series and dashed guides.",
        config: view(
          [SPENT, BY_WEEK_Q, BY_CATEGORY_Q],
          [
            { type: "hero", value: { query: "spent" }, format: "auto", icon: "car", eyebrow: "All-time maintenance", aside: "Tracked", caption: "Total spend across all categories" },
            { type: "chart", title: "Spend per week", kind: "bar", series: "by_week" },
            { type: "bars", title: "By category", series: "by_category", format: "auto" },
            { type: "chart", title: "Breakdown by category", kind: "pie", series: "by_category" },
          ],
          { style: "hero", color: "ink" },
        ),
      },
      {
        name: "Hero with graphs · blue",
        what: "The same glass on another colour: it is a tint of the fill, so it adapts to every view colour.",
        config: view(
          [SPENT, BY_WEEK_Q, BY_CATEGORY_Q],
          [
            { type: "hero", value: { query: "spent" }, format: "auto", icon: "car", eyebrow: "All-time maintenance", aside: "Tracked", caption: "Total spend across all categories" },
            { type: "chart", title: "Spend per week", kind: "bar", series: "by_week" },
            { type: "bars", title: "By category", series: "by_category", format: "auto" },
            { type: "chart", title: "Breakdown by category", kind: "pie", series: "by_category" },
          ],
          { style: "hero", color: "blue" },
        ),
      },
      {
        name: "Hero with alert",
        what: "Switches colour, and replaces the corner verdict, while a condition holds; here, spending over RM 1,200.",
        config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", icon: "wallet", aside: "On track", caption: "Spent this month" }], {
          style: "hero",
          color: "green",
          alert: { when: OVER, color: "red", text: "Over budget" },
        }),
      },
    ],
  },
];
