/**
 * Sample data for the component demos: collections and query results shaped exactly like what the
 * renderer components receive from the database, so the demos draw with the real components.
 */
import type { CollectionWithFields } from "@/lib/apps";
import type { Field, FieldOptions } from "@/lib/db/schema";
import type { CalendarDay, TableRow } from "@/lib/records";

const CREATED = new Date("2026-10-01T00:00:00Z");

/** A demo collection with the given fields, shaped like one loaded from the database. */
export function collection(key: string, label: string, dateFieldKey: string | null, fields: [string, string, Field["type"], FieldOptions?][]): CollectionWithFields {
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
    writePolicy: "open",
    schemaLocked: false,
    signedFieldKey: null,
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

