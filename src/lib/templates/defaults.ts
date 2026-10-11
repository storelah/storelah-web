/**
 * Storelah's default templates, seeded by scripts/templates-seed.ts (tenant_id null, author "Storelah"). Each is a
 * full TemplateSpec that passes lintBlueprint and the registry with no warnings, built to show the newer components
 * (goal, streak, leaderboard, heatmap, burndown, funnel, upcoming, kanban, filter chips, charts with series, summary
 * cards with a comparison) plus one designed view where it adds something no component draws.
 */
import type { TemplateCategory } from "@/lib/db/schema";
import type { CustomConfig } from "@/lib/registry/custom";
import type { TemplateCollection, TemplateComponent, TemplateField, TemplateSpec } from "./spec";

export type DefaultTemplate = { slug: string; name: string; description: string; category: TemplateCategory; spec: TemplateSpec };

// ---- builders --------------------------------------------------------------------------------------------------------

type FieldOpts = TemplateField["options"];
const f = (key: string, label: string, type: TemplateField["type"], description: string, options: FieldOpts = {}): TemplateField => ({ key, label, type, description, options });
const choices = (...pairs: [string, string][]): FieldOpts => ({ choices: pairs.map(([value, label]) => ({ value, label })) });
const myr: FieldOpts = { currency: "MYR" };
const now: FieldOpts = { defaultNow: true };
const col = (key: string, label: string, description: string, fields: TemplateField[]): TemplateCollection => ({ key, label, description, fields });
const c = (type: TemplateComponent["type"], title: string, config: Record<string, unknown>): TemplateComponent => ({ type, version: 1, title, config });

// ---- designed views --------------------------------------------------------------------------------------------------

/** Trip budget: what is left of RM 3,000 as the headline on colour, red with a verdict once over. */
const tripBudgetView: CustomConfig = {
  collection: "trip",
  wide: false,
  look: { style: "hero", color: "green", alert: { when: { value: { query: "spent" }, op: "gt", than: { number: 3000 } }, color: "red", text: "Over budget" } },
  queries: [
    { name: "spent", kind: "value", aggregate: "sum", field: "amount" },
    { name: "biggest", kind: "value", aggregate: "max", field: "amount" },
    { name: "average", kind: "value", aggregate: "avg", field: "amount" },
    { name: "per_day", kind: "series", aggregate: "sum", field: "amount", groupBy: { field: "date", bucket: "day" } },
  ],
  blocks: [
    { type: "hero", value: { op: "sub", a: { number: 3000 }, b: { query: "spent" } }, format: "auto", icon: "plane", eyebrow: "{today}", aside: "On track", caption: "left of RM 3,000" },
    { type: "stat", label: "Spent", value: { query: "spent" }, format: "auto" },
    { type: "stat", label: "Per entry", value: { query: "average" }, format: "auto" },
    { type: "stat", label: "Biggest", value: { query: "biggest" }, format: "auto" },
    { type: "chart", title: "Spent per day", kind: "bar", series: "per_day" },
  ],
};

/** Pill schedule: today's doses as a sideways strip, each with its own icon; a missed dose turns the card red. */
const pillScheduleView: CustomConfig = {
  collection: "doses",
  wide: false,
  look: { style: "hero", color: "purple", alert: { when: { value: { query: "missed" }, op: "gt", than: { number: 0 } }, color: "red", text: "Missed one" } },
  queries: [
    { name: "taken", kind: "value", aggregate: "count", period: "today", filters: [{ field: "status", op: "eq", value: "taken" }] },
    { name: "missed", kind: "value", aggregate: "count", period: "today", filters: [{ field: "status", op: "eq", value: "missed" }] },
    { name: "doses", kind: "value", aggregate: "count", period: "today" },
    { name: "schedule", kind: "rows", period: "today", sort: { field: "time", direction: "asc" }, limit: 8 },
  ],
  blocks: [
    { type: "hero", value: { query: "taken" }, format: "number", icon: "pill", eyebrow: "{today}", aside: "On schedule", caption: "of {doses} doses taken" },
    {
      type: "repeat",
      rows: "schedule",
      columns: 4,
      layout: "strip",
      items: [
        { type: "text", text: "{time}" },
        {
          type: "icon",
          icon: "clock",
          cases: [
            { field: "status", equals: "taken", icon: "check", tone: "ok" },
            { field: "status", equals: "missed", icon: "alert", tone: "bad" },
            { field: "status", equals: "due", icon: "clock", tone: "warn" },
          ],
        },
        { type: "text", text: "{medicine}", muted: true },
      ],
    },
  ],
};

/** Savings jars: per jar, an icon by kind, what is still to save and a badge once it is full. */
const savingsJarsView: CustomConfig = {
  collection: "jars",
  wide: false,
  queries: [
    { name: "saved", kind: "value", aggregate: "sum", field: "saved" },
    { name: "jars", kind: "rows", limit: 6 },
  ],
  blocks: [
    { type: "text", text: "{saved} saved across every jar.", muted: true },
    {
      type: "repeat",
      rows: "jars",
      columns: 3,
      items: [
        {
          type: "icon",
          icon: "piggy_bank",
          cases: [
            { field: "kind", equals: "travel", icon: "plane" },
            { field: "kind", equals: "home", icon: "home" },
            { field: "kind", equals: "gift", icon: "gift" },
          ],
        },
        { type: "heading", text: "{goal}" },
        { type: "stat", label: "Still to save", value: { op: "sub", a: { field: "target" }, b: { field: "saved" } }, format: "auto" },
        { type: "progress", label: "Saved", value: { field: "saved" }, max: { field: "target" }, style: "bar", format: "percent" },
        { type: "badge", text: "Jar full", tone: "ok", when: { value: { field: "saved" }, op: "gte", than: { field: "target" } } },
      ],
    },
  ],
};

/** Shop today: sales, orders and the average ticket side by side, a target badge and the latest sales. */
const shopTodayView: CustomConfig = {
  collection: "sales",
  wide: false,
  queries: [
    { name: "sales", kind: "value", aggregate: "sum", field: "total", period: "today" },
    { name: "orders", kind: "value", aggregate: "count", period: "today" },
    { name: "latest", kind: "rows", period: "today", limit: 8 },
  ],
  blocks: [
    { type: "stat", label: "Sales", value: { query: "sales" }, format: "auto", icon: "cash" },
    { type: "stat", label: "Orders", value: { query: "orders" }, format: "number", icon: "receipt" },
    { type: "stat", label: "Avg ticket", value: { op: "div", a: { query: "sales" }, b: { query: "orders" } }, format: "currency", icon: "chart_up" },
    { type: "badge", text: "Past today's RM 1,500 target", tone: "ok", when: { value: { query: "sales" }, op: "gte", than: { number: 1500 } } },
    { type: "divider" },
    {
      type: "repeat",
      rows: "latest",
      columns: 4,
      layout: "strip",
      items: [
        {
          type: "icon",
          icon: "money",
          cases: [
            { field: "payment", equals: "cash", icon: "cash", tone: "ok" },
            { field: "payment", equals: "card", icon: "card" },
          ],
        },
        { type: "stat", label: "", value: { field: "total" }, format: "auto" },
        { type: "text", text: "{item}", muted: true },
      ],
    },
  ],
};

// ---- the templates ---------------------------------------------------------------------------------------------------

const gym: DefaultTemplate = {
  slug: "gym-dashboard",
  name: "Gym dashboard",
  description: "Log every set and weigh-in by voice: weekly goal, streak, busiest hours, volume by muscle group and your weight trend.",
  category: "health",
  spec: {
    app: { name: "Gym", slug: "gym", description: "Workouts and weigh-ins, with a weekly goal and streak.", icon: "dumbbell", iconColor: "orange", color: "red", themed: true },
    collections: [
      col("workouts", "Workouts", "One exercise done in a gym session: what, which muscles, sets, reps, weight and how long.", [
        f("done_at", "When", "datetime", "When the exercise was done", now),
        f("exercise", "Exercise", "text", "Name of the exercise, e.g. bench press"),
        f("muscle", "Muscle group", "select", "Main muscle group worked", choices(["chest", "Chest"], ["back", "Back"], ["legs", "Legs"], ["shoulders", "Shoulders"], ["arms", "Arms"], ["core", "Core"])),
        f("sets", "Sets", "number", "Number of sets", { unit: "sets" }),
        f("reps", "Reps", "number", "Reps per set", { unit: "reps" }),
        f("weight", "Weight", "number", "Weight lifted per rep in kg", { unit: "kg" }),
        f("duration", "Duration", "number", "Minutes spent", { unit: "min" }),
        f("calories", "Calories", "number", "Calories burned", { unit: "kcal" }),
      ]),
      col("weigh_ins", "Weigh-ins", "A body weight reading on the scale, with body fat if known.", [
        f("date", "Date", "date", "Day of the reading", now),
        f("body_weight", "Body weight", "number", "Body weight in kg", { unit: "kg" }),
        f("body_fat", "Body fat", "number", "Body fat percentage", { unit: "%" }),
      ]),
    ],
    components: [
      c("summary_card", "Workouts this week", { collection: "workouts", label: "Workouts this week", aggregate: "count", period: "week", compare: "previous" }),
      c("summary_card", "Calories this week", { collection: "workouts", label: "Calories burned", aggregate: "sum", field: "calories", period: "week", compare: "previous" }),
      c("goal", "Weekly sessions", { collection: "workouts", aggregate: "count", period: "week", target: 12, style: "ring", label: "Exercises" }),
      c("streak", "Streak", { collection: "workouts", label: "workout" }),
      c("filter_chips", "Muscle group", { collection: "workouts", field: "muscle" }),
      c("chart", "Minutes per week by muscle", { collection: "workouts", kind: "bar", x: { field: "done_at", bucket: "week" }, y: { aggregate: "sum", field: "duration" }, series: "muscle", stack: "stacked" }),
      c("heatmap", "When you train", { collection: "workouts", layout: "weekday_hour", dateField: "done_at", aggregate: "count" }),
      c("leaderboard", "Most trained this month", { collection: "workouts", groupBy: "exercise", aggregate: "count", period: "month", limit: 5 }),
      c("summary_card", "Average weight", { collection: "weigh_ins", label: "Average weight this month", aggregate: "avg", field: "body_weight", period: "month", compare: "previous", goodDirection: "down" }),
      c("chart", "Weight trend", { collection: "weigh_ins", kind: "line", x: { field: "date", bucket: "day" }, y: { aggregate: "avg", field: "body_weight" } }),
      c("form", "Log exercise", { collection: "workouts", submitLabel: "Log exercise" }),
      c("form", "Weigh in", { collection: "weigh_ins", submitLabel: "Save weight" }),
      c("table", "Recent exercises", { collection: "workouts", columns: ["done_at", "exercise", "muscle", "sets", "reps", "weight"], sort: { field: "done_at", direction: "desc" } }),
    ],
  },
};

const finance: DefaultTemplate = {
  slug: "personal-finance",
  name: "Personal finance",
  description: "Spending against a monthly budget, where it goes, bills coming up and savings jars filling up.",
  category: "money",
  spec: {
    app: { name: "Money", slug: "money", description: "Spending, bills and savings jars.", icon: "wallet", iconColor: "green", color: "green", themed: true },
    collections: [
      col("expenses", "Expenses", "Money spent on one thing: what, how much, which category and how it was paid.", [
        f("date", "Date", "date", "Day of the spend", now),
        f("item", "Item", "text", "What was bought"),
        f("amount", "Amount", "currency", "Amount in ringgit, digits only", myr),
        f("category", "Category", "select", "Spending category", choices(["food", "Food"], ["transport", "Transport"], ["bills", "Bills"], ["shopping", "Shopping"], ["fun", "Fun"], ["health", "Health"])),
        f("payment", "Paid by", "select", "How it was paid", choices(["card", "Card"], ["ewallet", "E-wallet"], ["cash", "Cash"])),
      ]),
      col("bills", "Bills", "A bill to pay by a due date: who, how much, and whether it is paid.", [
        f("payee", "Bill", "text", "Who the bill is from, e.g. TNB"),
        f("amount", "Amount", "currency", "Amount due in ringgit", myr),
        f("due", "Due", "date", "Day the bill is due"),
        f("status", "Status", "select", "Paid or not yet", choices(["unpaid", "Unpaid"], ["paid", "Paid"])),
      ]),
      col("jars", "Savings jars", "A savings goal: what it is for, the target and how much is saved so far.", [
        f("goal", "Goal", "text", "What the money is for"),
        f("kind", "Kind", "select", "Kind of goal", choices(["travel", "Travel"], ["home", "Home"], ["gift", "Gift"], ["tech", "Tech"])),
        f("saved", "Saved", "currency", "Saved so far in ringgit", myr),
        f("target", "Target", "currency", "Amount to reach in ringgit", myr),
        f("updated", "Updated", "date", "Day the amount was last updated"),
      ]),
    ],
    components: [
      c("summary_card", "Spent this month", { collection: "expenses", label: "Spent this month", aggregate: "sum", field: "amount", period: "month", compare: "previous", goodDirection: "down" }),
      c("burndown", "Monthly budget", { collection: "expenses", field: "amount", dateField: "date", budget: 3000, period: "month" }),
      c("goal", "Spending limit", { collection: "expenses", aggregate: "sum", field: "amount", period: "month", target: 3000, direction: "down", style: "gauge", label: "Spent" }),
      c("filter_chips", "Category", { collection: "expenses", field: "category" }),
      c("chart", "Where it goes", { collection: "expenses", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }),
      c("chart", "Weekly spending", { collection: "expenses", kind: "bar", x: { field: "date", bucket: "week" }, y: { aggregate: "sum", field: "amount" }, series: "payment", stack: "grouped" }),
      c("leaderboard", "Biggest spends this month", { collection: "expenses", groupBy: "item", aggregate: "sum", field: "amount", period: "month", limit: 5 }),
      c("heatmap", "Spending days", { collection: "expenses", layout: "year", dateField: "date", aggregate: "sum", field: "amount" }),
      c("upcoming", "Bills due", { collection: "bills", dateField: "due", titleField: "payee", subtitleField: "amount", statusField: "status", doneValue: "paid", overdueDays: 30, limit: 6 }),
      c("custom", "My jars", savingsJarsView as unknown as Record<string, unknown>),
      c("form", "Add expense", { collection: "expenses", submitLabel: "Add expense" }),
      c("form", "Add bill", { collection: "bills", submitLabel: "Add bill" }),
      c("form", "Add jar", { collection: "jars", submitLabel: "Save jar" }),
      c("table", "Recent spending", { collection: "expenses", columns: ["date", "item", "amount", "category", "payment"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

const shop: DefaultTemplate = {
  slug: "shop-sales",
  name: "Shop sales",
  description: "A small shop or stall: today's takings, busy hours, best sellers and catering orders from enquiry to paid.",
  category: "business",
  spec: {
    app: { name: "Kedai", slug: "kedai", description: "Daily sales and catering orders.", icon: "shopping", iconColor: "amber", color: "yellow", themed: true },
    collections: [
      col("sales", "Sales", "One sale at the counter: what was sold, the total, how it was paid and how it was ordered.", [
        f("sold_at", "Time", "datetime", "When the sale was made", now),
        f("item", "Item", "text", "What was sold"),
        f("qty", "Qty", "number", "How many", { unit: "pcs" }),
        f("total", "Total", "currency", "Total paid in ringgit", myr),
        f("payment", "Payment", "select", "How the customer paid", choices(["cash", "Cash"], ["qr", "DuitNow QR"], ["card", "Card"])),
        f("channel", "Channel", "select", "How it was ordered", choices(["walk_in", "Walk-in"], ["delivery", "Delivery"], ["phone", "Phone order"])),
      ]),
      col("orders", "Catering orders", "A catering or bulk order: the customer, its value, its stage and the delivery day.", [
        f("customer", "Customer", "text", "Who ordered"),
        f("value", "Value", "currency", "Order value in ringgit", myr),
        f("stage", "Stage", "select", "Where the order is", choices(["enquiry", "Enquiry"], ["quoted", "Quoted"], ["confirmed", "Confirmed"], ["delivered", "Delivered"], ["paid", "Paid"])),
        f("due", "Delivery day", "date", "Day the order is delivered"),
        f("pax", "Pax", "number", "Number of people", { unit: "pax" }),
      ]),
    ],
    components: [
      c("custom", "Kedai today", shopTodayView as unknown as Record<string, unknown>),
      c("summary_card", "Sales this week", { collection: "sales", label: "Sales this week", aggregate: "sum", field: "total", period: "week", compare: "previous" }),
      c("summary_card", "Orders today", { collection: "sales", label: "Orders today", aggregate: "count", period: "today", compare: "previous" }),
      c("goal", "Monthly sales", { collection: "sales", aggregate: "sum", field: "total", period: "month", target: 8000, style: "bar", pace: true, label: "Sales" }),
      c("filter_chips", "Channel", { collection: "sales", field: "channel" }),
      c("chart", "Daily sales", { collection: "sales", kind: "line", x: { field: "sold_at", bucket: "day" }, y: { aggregate: "sum", field: "total" }, series: "payment" }),
      c("heatmap", "Busy hours", { collection: "sales", layout: "weekday_hour", dateField: "sold_at", aggregate: "sum", field: "total" }),
      c("leaderboard", "Best sellers this month", { collection: "sales", groupBy: "item", aggregate: "sum", field: "total", period: "month", limit: 6 }),
      c("kanban", "Catering pipeline", { collection: "orders", groupField: "stage", titleField: "customer", subtitleField: "pax", amountField: "value", sumField: "value", dateField: "due", order: "date_asc", perColumn: 4 }),
      c("funnel", "Enquiry to paid", { collection: "orders", stage: "stage", aggregate: "count" }),
      c("upcoming", "Deliveries", { collection: "orders", dateField: "due", titleField: "customer", subtitleField: "value", statusField: "stage", doneValue: "paid", overdueDays: 14, limit: 6 }),
      c("form", "Record sale", { collection: "sales", submitLabel: "Record sale" }),
      c("form", "New order", { collection: "orders", submitLabel: "Save order" }),
      c("table", "Today's sales", { collection: "sales", columns: ["sold_at", "item", "qty", "total", "payment", "channel"], sort: { field: "sold_at", direction: "desc" } }),
    ],
  },
};

const trip: DefaultTemplate = {
  slug: "trip-budget",
  name: "Trip budget",
  description: "Keep a trip on budget: what is left, spending per day and per category, and the plan for each day.",
  category: "travel",
  spec: {
    app: { name: "Trip", slug: "trip", description: "Trip spending against a RM 3,000 budget, and the itinerary.", icon: "sun", iconColor: "cyan", color: "blue", themed: true },
    collections: [
      col("trip", "Trip spending", "Money spent on the trip: what, how much, the category and the town.", [
        f("date", "Date", "date", "Day of the spend", now),
        f("item", "Item", "text", "What it was for"),
        f("amount", "Amount", "currency", "Amount in ringgit", myr),
        f("category", "Category", "select", "Kind of spend", choices(["food", "Food"], ["stay", "Stay"], ["transport", "Transport"], ["fun", "Fun"])),
        f("city", "Town", "text", "Where it was spent"),
      ]),
      col("plan", "Itinerary", "A planned activity on the trip: what, which day, where, and whether it is booked or done.", [
        f("activity", "Activity", "text", "What to do"),
        f("day", "Day", "date", "Day it is planned for"),
        f("city", "Town", "text", "Where it happens"),
        f("status", "Status", "select", "Planned, booked or done", choices(["planned", "Planned"], ["booked", "Booked"], ["done", "Done"])),
      ]),
    ],
    components: [
      c("custom", "Trip budget", tripBudgetView as unknown as Record<string, unknown>),
      c("burndown", "Budget left", { collection: "trip", field: "amount", dateField: "date", budget: 3000, period: "month" }),
      c("summary_card", "Spent this week", { collection: "trip", label: "Spent this week", aggregate: "sum", field: "amount", period: "week", compare: "previous", goodDirection: "down" }),
      c("filter_chips", "Category", { collection: "trip", field: "category" }),
      c("chart", "Spent per day", { collection: "trip", kind: "bar", x: { field: "date", bucket: "day" }, y: { aggregate: "sum", field: "amount" }, series: "category", stack: "stacked" }),
      c("chart", "By category", { collection: "trip", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }),
      c("leaderboard", "Spend by town", { collection: "trip", groupBy: "city", aggregate: "sum", field: "amount", limit: 5 }),
      c("upcoming", "Next up", { collection: "plan", dateField: "day", titleField: "activity", subtitleField: "city", statusField: "status", doneValue: "done", overdueDays: 2, limit: 6 }),
      c("kanban", "Plan board", { collection: "plan", groupField: "status", titleField: "activity", subtitleField: "city", dateField: "day", order: "date_asc", perColumn: 5 }),
      c("form", "Add spend", { collection: "trip", submitLabel: "Add spend" }),
      c("form", "Add activity", { collection: "plan", submitLabel: "Add to plan" }),
      c("table", "All spending", { collection: "trip", columns: ["date", "item", "amount", "category", "city"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

const habits: DefaultTemplate = {
  slug: "habits-meds",
  name: "Habits & meds",
  description: "Today's pills at a glance, missed doses flagged, and daily habits with a streak, a weekly goal and a year of check-ins.",
  category: "habits",
  spec: {
    app: { name: "Habits", slug: "habits", description: "Medication doses and daily habits.", icon: "heart", iconColor: "purple", color: "purple", themed: true },
    collections: [
      col("doses", "Doses", "One scheduled dose of a medicine: which, the time, and whether it was taken.", [
        f("medicine", "Medicine", "text", "Name of the medicine"),
        f("time", "Time", "text", "Scheduled time, e.g. 8:00"),
        f("status", "Status", "select", "Taken, due, missed or later", choices(["taken", "Taken"], ["due", "Due"], ["missed", "Missed"], ["later", "Later"])),
        f("date", "Date", "date", "Day of the dose", now),
      ]),
      col("habits", "Habits", "One check-in of a daily habit: which habit, how many minutes, and a note.", [
        f("done_at", "When", "datetime", "When it was done", now),
        f("habit", "Habit", "select", "Which habit", choices(["walk", "Walk"], ["read", "Read"], ["meditate", "Meditate"], ["stretch", "Stretch"], ["journal", "Journal"])),
        f("minutes", "Minutes", "number", "How long, in minutes", { unit: "min" }),
        f("note", "Note", "text", "Anything worth remembering"),
      ]),
    ],
    components: [
      c("custom", "Today's pills", pillScheduleView as unknown as Record<string, unknown>),
      c("upcoming", "Still to take", { collection: "doses", dateField: "date", titleField: "medicine", subtitleField: "time", statusField: "status", doneValue: "taken", overdueDays: 1, limit: 8 }),
      c("summary_card", "Doses this week", { collection: "doses", label: "Doses logged this week", aggregate: "count", period: "week", compare: "previous" }),
      c("chart", "Doses by week", { collection: "doses", kind: "bar", x: { field: "date", bucket: "week" }, y: { aggregate: "count" }, series: "status", stack: "stacked" }),
      c("streak", "Active days", { collection: "habits", label: "active day", field: "minutes", min: 20 }),
      c("goal", "Minutes this week", { collection: "habits", aggregate: "sum", field: "minutes", period: "week", target: 420, style: "ring", pace: true, label: "Minutes" }),
      c("filter_chips", "Habit", { collection: "habits", field: "habit" }),
      c("heatmap", "A year of check-ins", { collection: "habits", layout: "year", dateField: "done_at", aggregate: "count" }),
      c("leaderboard", "Top habits this month", { collection: "habits", groupBy: "habit", aggregate: "sum", field: "minutes", period: "month", limit: 5 }),
      c("form", "Log dose", { collection: "doses", submitLabel: "Log dose" }),
      c("form", "Check in", { collection: "habits", submitLabel: "Check in" }),
      c("table", "Recent doses", { collection: "doses", columns: ["date", "time", "medicine", "status"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

/** In listing order. */
export const DEFAULT_TEMPLATES: DefaultTemplate[] = [gym, finance, shop, trip, habits];
