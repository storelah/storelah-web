// To-do's and Gym's tables and widgets as src/lib/templates/defaults.ts writes them, for the widget tests, and the widget
// Expenses from before it moved to blocks (FINANCE, WIDGET_EXPENSES), which still exercises its kinds. Kept here rather
// than imported from there: packages/shared cannot import the web app.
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
    home: { order: 2 },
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

/**
 * Expenses as it was before it moved to blocks, whole: a template built from widgets, with a budget (`limit`), whose
 * tables and cards the Customise and widget tests still need. No published template has a `limit` or `rank` now, and both
 * stay in the schema.
 */
export const WIDGET_EXPENSES = {
  "app": {
    "name": "Expenses",
    "slug": "finance",
    "description": "What you spend this month, where it goes and what adds up.",
    "icon": "wallet",
    "iconColor": "green"
  },
  "collections": [
    {
      "key": "expenses",
      "label": "Spending",
      "description": "Money spent on one thing, such as \"nasi lemak RM8.50\", \"Grab to the office, 14\" or \"dinner 120, split 4\": what, one's own share, the category, what others owe back, the day, a note. One entry per thing. Not money in, and not a Touch 'n Go reload or a transfer: moving money is not spending.",
      "fields": [
        {
          "key": "item",
          "label": "What",
          "type": "text",
          "description": "What it was, in a few words, e.g. \"Teh tarik\", \"Grab to the office\" or \"Shoes from Shopee\"",
          "options": {}
        },
        {
          "key": "amount",
          "label": "Amount",
          "type": "currency",
          "description": "One's own share in ringgit, digits only: \"nasi lemak RM8.50\" is 8.50; \"dinner 120, split 4\" is 30 (the rest is owed); \"belanja\" (treated them) is the whole bill",
          "options": {
            "currency": "MYR"
          }
        },
        {
          "key": "category",
          "label": "Category",
          "type": "select",
          "description": "Kind of spend: a meal, a drink or GrabFood is Food; a Grab ride, parking or petrol is Transport; TNB, Unifi, rent or a phone plan is Bills; Shopee is Shopping; money for parents is Family",
          "options": {
            "choices": [
              {
                "value": "food",
                "label": "Food"
              },
              {
                "value": "transport",
                "label": "Transport"
              },
              {
                "value": "bills",
                "label": "Bills"
              },
              {
                "value": "shopping",
                "label": "Shopping"
              },
              {
                "value": "fun",
                "label": "Fun"
              },
              {
                "value": "health",
                "label": "Health"
              },
              {
                "value": "family",
                "label": "Family"
              },
              {
                "value": "other",
                "label": "Other"
              }
            ]
          }
        },
        {
          "key": "owed",
          "label": "Owed",
          "type": "currency",
          "description": "What others owe back from this spend, in ringgit: \"dinner 120, split 4\" is 90; empty unless a split or paying for others is said, and nothing for \"belanja\" (treated them)",
          "options": {
            "currency": "MYR"
          }
        },
        {
          "key": "owed_by",
          "label": "Owed by",
          "type": "text",
          "description": "Who owes it, as said, e.g. \"Mei and Hafiz\"; empty when nothing is owed",
          "options": {}
        },
        {
          "key": "date",
          "label": "Date",
          "type": "date",
          "description": "Day of the spend",
          "options": {
            "defaultNow": true
          }
        },
        {
          "key": "note",
          "label": "Note",
          "type": "text",
          "description": "Anything worth remembering",
          "options": {}
        }
      ]
    },
    {
      "key": "income",
      "label": "Money in",
      "description": "Money coming in, such as \"salary in, 3,300\", \"gaji masuk 3,300\" or \"freelance job 500\": where it came from, how much, the day, and a note.",
      "fields": [
        {
          "key": "source",
          "label": "What",
          "type": "text",
          "description": "Where the money came from, e.g. \"Salary\" or \"Freelance\"",
          "options": {}
        },
        {
          "key": "amount",
          "label": "Amount",
          "type": "currency",
          "description": "Amount in ringgit, digits only",
          "options": {
            "currency": "MYR"
          }
        },
        {
          "key": "date",
          "label": "Date",
          "type": "date",
          "description": "Day it came in",
          "options": {
            "defaultNow": true
          }
        },
        {
          "key": "note",
          "label": "Note",
          "type": "text",
          "description": "Anything worth remembering",
          "options": {}
        }
      ]
    }
  ],
  "components": [
    {
      "type": "widget",
      "version": 1,
      "title": "Spent this month",
      "config": {
        "collection": "expenses",
        "kind": "total",
        "aggregate": "sum",
        "field": "amount",
        "period": "month",
        "compare": "previous",
        "goodDirection": "down",
        "status": "trend",
        "limit": 2500,
        "home": {
          "order": 1,
          "caption": []
        },
        "page": false
      }
    },
    {
      "type": "widget",
      "version": 1,
      "title": "Where it goes",
      "config": {
        "collection": "expenses",
        "kind": "group_share",
        "groupBy": "category",
        "aggregate": "sum",
        "field": "amount",
        "period": "month",
        "home": {
          "order": 2
        },
        "page": {
          "rows": 4
        }
      }
    },
    {
      "type": "widget",
      "version": 1,
      "title": "Adds up",
      "config": {
        "collection": "expenses",
        "kind": "group_share",
        "groupBy": "item",
        "aggregate": "sum",
        "field": "amount",
        "period": "month",
        "rank": "count",
        "page": {
          "rows": 4
        }
      }
    },
    {
      "type": "widget",
      "version": 1,
      "title": "Last 7 days",
      "config": {
        "collection": "expenses",
        "kind": "daily_bars",
        "aggregate": "sum",
        "field": "amount",
        "days": 7,
        "page": {
          "valueLabels": "all",
          "height": 120
        }
      }
    },
    {
      "type": "form",
      "version": 1,
      "title": "Add spending",
      "config": {
        "collection": "expenses",
        "submitLabel": "Add spending"
      }
    },
    {
      "type": "form",
      "version": 1,
      "title": "Add money in",
      "config": {
        "collection": "income",
        "submitLabel": "Add money in"
      }
    },
    {
      "type": "table",
      "version": 1,
      "title": "All spending",
      "config": {
        "collection": "expenses",
        "columns": [
          "date",
          "item",
          "amount",
          "category",
          "owed",
          "owed_by",
          "note"
        ],
        "sort": {
          "field": "date",
          "direction": "desc"
        }
      }
    }
  ]
} as unknown as TemplateSpec;
