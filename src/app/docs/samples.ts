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

type Variant = { name: string; config: CustomConfig; collection?: CollectionWithFields };
/** One block of the block-view vocabulary, with its named variants. `cols`: variants side by side on a wide screen. */
export type BlockDoc = { id: string; cols: 1 | 2; variants: Variant[] };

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
    cols: 1,
    variants: [
      { name: "Number", config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", caption: "Spent this month" }]) },
      {
        name: "Full",
       
        config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", icon: "wallet", eyebrow: "{today}", aside: "On track", caption: "Spent this month" }]),
      },
    ],
  },
  {
    id: "block-stat",
    cols: 2,
    variants: [
      { name: "Single", config: view([SPENT], [{ type: "stat", label: "Spent", value: { query: "spent" }, format: "auto", icon: "wallet", sub: "this month" }]) },
      {
        name: "Side by side",
       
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
    cols: 2,
    variants: [
      { name: "Bar", config: view([SPENT], [{ type: "progress", label: "Monthly budget", value: { query: "spent" }, max: { number: 1500 }, style: "bar", format: "currency" }]) },
      { name: "Ring", config: view([SPENT], [{ type: "progress", label: "Monthly budget", value: { query: "spent" }, max: { number: 1500 }, style: "ring", format: "currency" }]) },
      { name: "Over target", config: view([SPENT], [{ type: "progress", label: "Monthly budget", value: { query: "spent" }, max: { number: 1000 }, style: "bar", format: "currency" }]) },
    ],
  },
  {
    id: "block-badge",
    cols: 2,
    variants: [
      {
        name: "Tones",
       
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
       
        config: view([SPENT], [{ type: "text", text: "Spent {spent} this month.", muted: true }, { type: "badge", text: "Over RM 1,200", tone: "warn", when: OVER }]),
      },
    ],
  },
  {
    id: "block-icon",
    cols: 1,
    variants: [
      { name: "Chip", config: view([], [{ type: "icon", icon: "piggy_bank", tone: "ok" }]) },
      {
        name: "Per entry",
       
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
    cols: 1,
    variants: [{ name: "Ranked", config: view([BY_CATEGORY_Q], [{ type: "bars", title: "By category", series: "by_category", format: "auto" }]) }],
  },
  {
    id: "block-chart",
    cols: 2,
    variants: [
      { name: "Bar", config: view([BY_CATEGORY_Q], [{ type: "chart", title: "By category", kind: "bar", series: "by_category" }]) },
      { name: "Line", config: view([BY_WEEK_Q], [{ type: "chart", title: "By week", kind: "line", series: "by_week" }]) },
      { name: "Pie", config: view([BY_CATEGORY_Q], [{ type: "chart", title: "Share", kind: "pie", series: "by_category" }]) },
    ],
  },
  {
    id: "block-text",
    cols: 2,
    variants: [
      {
        name: "Heading and text",
       
        config: view([SPENT], [{ type: "heading", text: "This month" }, { type: "text", text: "You have spent {spent} so far." }, { type: "text", text: "Updated {today}", muted: true }]),
      },
      { name: "Divider", config: view([], [{ type: "text", text: "Above the line" }, { type: "divider" }, { type: "text", text: "Below the line" }]) },
    ],
  },
  {
    id: "block-repeat",
    cols: 1,
    variants: [
      {
        name: "Grid",
       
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
    cols: 1,
    variants: [
      { name: "Plain", config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", icon: "wallet", caption: "Spent this month" }], { style: "plain" }) },
      {
        name: "Hero",
       
        config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", icon: "wallet", aside: "On track", caption: "Spent this month" }], { style: "hero", color: "green" }),
      },
      {
        name: "Hero with graphs · ink",
       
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
       
        config: view([SPENT], [{ type: "hero", value: { query: "spent" }, format: "auto", icon: "wallet", aside: "On track", caption: "Spent this month" }], {
          style: "hero",
          color: "green",
          alert: { when: OVER, color: "red", text: "Over budget" },
        }),
      },
    ],
  },
];
