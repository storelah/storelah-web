// The three featured templates' tables and widgets (Expenses, To-do, Gym) as src/lib/templates/defaults.ts writes them,
// for the widget tests. Kept here rather than imported from there: packages/shared cannot import the web app.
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

export const expenses = col("expenses", "Spending", [
  f("date", "Date", "date", { defaultNow: true }),
  f("item", "What", "text"),
  f("amount", "Amount", "currency", { currency: "MYR" }),
  f(
    "category",
    "Category",
    "select",
    choices("food", "transport", "bills", "shopping", "fun", "health", "family", "other"),
  ),
  f("owed", "Owed", "currency", { currency: "MYR" }),
  f("owed_by", "Owed by", "text"),
  f("note", "Note", "text"),
]);
export const tasks = col("tasks", "Tasks", [
  f("title", "Title", "text"),
  f("due", "Due", "datetime"),
  f("done", "Done", "boolean"),
  f("done_at", "Done at", "datetime"),
  f("note", "Note", "text"),
]);
/** A workouts table of the older Exercise template (two tables joined by the day), for the kinds' own tests. */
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
export const lifts = col("lifts", "Exercises", [
  f("date", "Date", "date", { defaultNow: true }),
  f("exercise", "Exercise", "text"),
  f("muscle_group", "Muscle group", "select", choices("chest", "back", "legs", "shoulders", "arms", "abs", "cardio")),
  f("sets", "Sets", "number"),
  f("reps", "Reps", "number"),
  f("weight", "Weight", "number", { unit: "kg" }),
  f("weights", "Weights", "text"),
  f("minutes", "Minutes", "number", { unit: "min" }),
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
    limit: 2500,
    home: { order: 1, caption: [] },
    page: false,
  }),
  w("Where it goes", {
    collection: "expenses",
    kind: "group_share",
    groupBy: "category",
    aggregate: "sum",
    field: "amount",
    period: "month",
    home: { order: 2 },
    page: { rows: 4 },
  }),
  w("Adds up", {
    collection: "expenses",
    kind: "group_share",
    groupBy: "item",
    aggregate: "sum",
    field: "amount",
    period: "month",
    rank: "count",
    page: { rows: 4 },
  }),
  w("Last 7 days", {
    collection: "expenses",
    kind: "daily_bars",
    aggregate: "sum",
    field: "amount",
    days: 7,
    page: { valueLabels: "all", height: 120 },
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
    period: "today",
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
  w("Putting off", {
    collection: "tasks",
    kind: "open_items",
    titleField: "title",
    dueField: "due",
    doneField: "done",
    doneAtField: "done_at",
    waitingDays: 7,
    page: { rows: 3 },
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
    collection: "lifts",
    kind: "week_days",
    aggregate: "count",
    period: "week",
    goal: 4,
    status: "week_streak",
    streakMin: 2,
    home: { order: 1, unit: " days" },
    page: { unit: " days" },
  }),
  w("Heaviest set", {
    collection: "lifts",
    kind: "progress",
    groupBy: "exercise",
    aggregate: "max",
    field: "weight",
    detailField: "reps",
    home: { order: 2, weeks: 12 },
    page: { weeks: 12 },
  }),
  w("Muscle groups", {
    collection: "lifts",
    kind: "group_share",
    groupBy: "muscle_group",
    aggregate: "sum",
    field: "sets",
    period: "month",
    lastEntry: true,
    page: { rows: 6 },
  }),
  w("Cost per visit", {
    collection: "lifts",
    kind: "cost_per_use",
    cost: 200,
    currency: "MYR",
    period: "month",
    dayLabel: "visits",
  }),
  w("This month", {
    collection: "lifts",
    kind: "heatmap",
    aggregate: "sum",
    field: "sets",
    period: "month",
    page: { gap: 3 },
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
  spec("finance", "Expenses", [expenses], FINANCE),
  spec("todo", "To-do", [tasks], TODO),
  spec("exercise", "Gym", [lifts], EXERCISE),
];
