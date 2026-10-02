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

/** Calendar days of the month that holds `today` (YYYY-MM-DD). */
export function calendarDays(today: string): CalendarDay[] {
  const month = today.slice(0, 7);
  return [
    { day: `${month}-02`, count: 2, titles: ["Nasi lemak", "Grab to office"] },
    { day: `${month}-05`, count: 1, titles: ["Electricity"] },
    { day: `${month}-11`, count: 3, titles: ["Cinema", "Groceries"] },
  ];
}

/** Query results for the block-view demos, by query name. */
export const VIEW_DATA: Record<string, CustomResult> = {
  spent: { kind: "value", value: 1240 },
  by_category: { kind: "series", points: BY_CATEGORY },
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

/** Block views: the same vocabulary composed four ways. */
export const BLOCK_VIEWS: { title: string; what: string; config: CustomConfig; collection: CollectionWithFields }[] = [
  {
    title: "Spending",
    what: "Hero look: a coloured fill, one big number, a verdict, then ranked bars.",
    collection: EXPENSES,
    config: {
      collection: "expenses",
      wide: false,
      look: { style: "hero", color: "green" },
      queries: [SPENT, { name: "by_category", kind: "series", aggregate: "sum", field: "amount", groupBy: { field: "category", bucket: "value" } }],
      blocks: [
        { type: "hero", value: { query: "spent" }, format: "auto", icon: "wallet", eyebrow: "{today}", aside: "On track", caption: "Spent this month" },
        { type: "bars", title: "By category", series: "by_category", format: "auto" },
      ],
    },
  },
  {
    title: "Budget",
    what: "Plain look: stats side by side, a progress bar, and a badge that shows only when its condition holds.",
    collection: EXPENSES,
    config: {
      collection: "expenses",
      wide: false,
      look: { style: "plain" },
      queries: [SPENT],
      blocks: [
        { type: "stat", label: "Spent", value: { query: "spent" }, format: "auto", icon: "wallet" },
        { type: "stat", label: "Left", value: { op: "sub", a: { number: 1500 }, b: { query: "spent" } }, format: "currency", icon: "piggy_bank" },
        { type: "progress", label: "Monthly budget", value: { query: "spent" }, max: { number: 1500 }, style: "bar", format: "currency" },
        { type: "badge", text: "Over 80% of the budget", tone: "warn", when: { value: { query: "spent" }, op: "gt", than: { number: 1200 } } },
      ],
    },
  },
  {
    title: "Goals",
    what: "Repeat block, grid layout: the same items drawn once per entry, here a progress ring per goal.",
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
    title: "Latest",
    what: "Repeat block, strip layout: small tiles that scroll sideways, with an icon chosen per entry.",
    collection: EXPENSES,
    config: {
      collection: "expenses",
      wide: false,
      queries: [{ name: "recent", kind: "rows", limit: 8 }],
      blocks: [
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
                { field: "category", equals: "food", icon: "food" },
                { field: "category", equals: "transport", icon: "car" },
                { field: "category", equals: "bills", icon: "invoice", tone: "warn" },
                { field: "category", equals: "fun", icon: "star" },
              ],
            },
            { type: "stat", label: "", value: { field: "amount" }, format: "auto" },
          ],
        },
      ],
    },
  },
];

/** Every block a block view is made of. */
export const BLOCK_VOCABULARY: [string, string][] = [
  ["hero", "The one big number, with an icon, an eyebrow line, a corner verdict and a caption."],
  ["stat", "A headline number with a label; consecutive stats sit side by side."],
  ["progress", "Progress toward a target, as a bar or a ring."],
  ["badge", "A short label in a tone, shown only while its condition holds."],
  ["icon", "An icon in a round chip; inside a repeat, chosen per entry."],
  ["bars", "Ranked horizontal bars over a grouped query."],
  ["chart", "A bar, line or pie chart over a grouped query."],
  ["heading / text", "Words, with {placeholders} for numbers and fields."],
  ["divider", "A hairline between parts."],
  ["repeat", "Draws its items once per entry: a grid of cards, or a sideways strip of tiles."],
  ["look", "The whole view: plain white, or a hero fill in one of six colours that switches while an alert condition holds."],
];
