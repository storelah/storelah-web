// The three starter templates' tables and widgets as the contract (§2.6) writes them, for the widget tests. Kept here
// rather than imported from src/lib/templates/defaults.ts: packages/shared cannot import the web app.
import type { WidgetConfig } from "../src/registry/types/widget";
import type { TemplateCollection, TemplateComponent, TemplateField, TemplateSpec } from "../src/templates/spec";

type Opts = TemplateField["options"];
const f = (key: string, label: string, type: TemplateField["type"], options: Opts = {}): TemplateField => ({
  key,
  label,
  type,
  description: label,
  options,
});
const choices = (...values: string[]): Opts => ({
  choices: values.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1).replace(/_/g, " ") })),
});
const col = (key: string, label: string, fields: TemplateField[]): TemplateCollection => ({
  key,
  label,
  description: label,
  fields,
});
const w = (title: string, config: WidgetConfig): TemplateComponent => ({ type: "widget", version: 1, title, config });

export const expenses = col("expenses", "Expenses", [
  f("date", "Date", "date", { defaultNow: true }),
  f("item", "What", "text"),
  f("amount", "Amount", "currency", { currency: "MYR" }),
  f("category", "Category", "select", choices("food", "transport", "bills", "shopping", "fun", "health", "other")),
  f("payment", "Payment", "select", choices("cash", "card", "ewallet", "online_banking")),
  f("note", "Note", "text"),
]);
export const tasks = col("tasks", "Tasks", [
  f("title", "Title", "text"),
  f("due", "Due", "datetime"),
  f("done", "Done", "boolean"),
  f("done_at", "Done at", "datetime"),
  f("note", "Note", "text"),
]);
export const workouts = col("workouts", "Workouts", [
  f("date", "Date", "date", { defaultNow: true }),
  f("name", "Name", "text"),
  f(
    "muscle_group",
    "Muscle group",
    "select",
    choices("chest", "back", "legs", "shoulders", "arms", "core", "full_body", "cardio"),
  ),
  f("duration", "Duration", "number", { unit: "min" }),
  f("where", "Where", "location"),
  f("note", "Note", "text"),
]);
export const lifts = col("lifts", "Lifts", [
  f("date", "Date", "date", { defaultNow: true }),
  f("exercise", "Exercise", "text"),
  f("sets", "Sets", "number"),
  f("reps", "Reps", "number"),
  f("weight", "Weight", "number", { unit: "kg" }),
  f("workout", "Workout", "text"),
]);

export const FINANCE: TemplateComponent[] = [
  w("Spent this month", {
    collection: "expenses",
    kind: "total",
    aggregate: "sum",
    field: "amount",
    period: "month",
    compare: "previous",
    goodDirection: "down",
    status: "trend",
    limit: 3000,
    home: { order: 1, caption: ["of_limit", "days_left"] },
    page: { title: "{month}", unit: " spent", caption: ["of_limit", "left", "days_left"] },
  }),
  w("Last 7 days", {
    collection: "expenses",
    kind: "daily_bars",
    aggregate: "sum",
    field: "amount",
    days: 7,
    limit: 3000,
    status: "per_day_limit",
    home: { order: 2, valueLabels: "today", height: 72 },
    page: { valueLabels: "all", height: 120 },
  }),
  w("By category", {
    collection: "expenses",
    kind: "group_share",
    groupBy: "category",
    aggregate: "sum",
    field: "amount",
    period: "month",
    page: { rows: 4 },
  }),
  w("Recent transactions", {
    collection: "expenses",
    kind: "entries",
    titleField: "item",
    metaFields: ["category", "payment"],
    trailingField: "amount",
    groupByDay: true,
    page: { rows: 20, bare: true },
  }),
];
export const TODO: TemplateComponent[] = [
  w("Today", {
    collection: "tasks",
    kind: "open_items",
    titleField: "title",
    dueField: "due",
    doneField: "done",
    doneAtField: "done_at",
    status: "overdue",
    home: { order: 1, rows: 3, unit: " left" },
    page: false,
  }),
  w("Tasks", {
    collection: "tasks",
    kind: "item_board",
    titleField: "title",
    dueField: "due",
    doneField: "done",
    doneAtField: "done_at",
    page: { bare: true },
  }),
  w("Done this week", {
    collection: "tasks",
    kind: "week_bars",
    aggregate: "count",
    dateField: "done_at",
    period: "week",
    compare: "previous",
    goodDirection: "up",
    status: "trend",
    home: { order: 2, layout: "inline", valueLabels: "none" },
    page: { valueLabels: "all", height: 72 },
  }),
];
export const EXERCISE: TemplateComponent[] = [
  w("This week", {
    collection: "workouts",
    kind: "week_days",
    aggregate: "count",
    period: "week",
    goal: 4,
    status: "streak",
    streakMin: 2,
    home: { order: 1, unit: " workouts" },
    page: { unit: " workouts" },
  }),
  w("Last 6 months", {
    collection: "workouts",
    kind: "heatmap",
    aggregate: "sum",
    field: "duration",
    compare: "previous",
    goodDirection: "up",
    status: "trend",
    home: { order: 2, weeks: 26, cell: 11, gap: 2 },
    page: { title: "Last 12 weeks", weeks: 12, gap: 3, scale: true },
  }),
  w("Personal bests", {
    collection: "lifts",
    kind: "top_values",
    groupBy: "exercise",
    aggregate: "max",
    field: "weight",
    recentDays: 30,
    page: { rows: 3 },
  }),
  w("Recent workouts", {
    collection: "workouts",
    kind: "entries",
    titleField: "name",
    metaFields: ["muscle_group"],
    related: { collection: "lifts", label: "exercises" },
    trailingField: "duration",
    page: { rows: 10, bare: true },
  }),
];

const spec = (
  slug: string,
  name: string,
  collections: TemplateCollection[],
  components: TemplateComponent[],
): TemplateSpec => ({
  app: { name, slug, description: name },
  collections,
  components,
});
export const SPECS: TemplateSpec[] = [
  spec("personal-finance", "Finance", [expenses], FINANCE),
  spec("todo-list", "To-do", [tasks], TODO),
  spec("exercise", "Exercise", [workouts, lifts], EXERCISE),
];
