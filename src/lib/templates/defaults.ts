/**
 * Storelah's default templates, seeded by scripts/templates-seed.ts (tenant_id null, author "Storelah"): the specific
 * templates (a worked case each) and the starters (general bases). The galleries list only three of them
 * (FEATURED_TEMPLATE_SLUGS in packages/shared/src/templates/gallery.ts: Expenses, To-do, Gym), each built from
 * widgets (src/lib/registry/types/widget.ts): cards configured by data, drawn by the generic widget renderer, and each
 * with a story and things to say for its page. The rest stay seeded and published, so apps made from them and links to
 * them keep working. Each is a full TemplateSpec that passes lintBlueprint and the registry with no warnings.
 */
import type { TemplateCategory } from "@/lib/db/schema";
import type { CustomConfig } from "@/lib/registry/custom";
import type { TemplateCollection, TemplateComponent, TemplateField, TemplateSpec } from "./spec";

export type DefaultTemplate = {
  slug: string;
  name: string;
  description: string;
  /** Who or what it is for, in a line or two: its page's paragraph when it has no story. */
  goodFor: string;
  /**
   * One person's use of it in a short paragraph, told on its page in place of goodFor (the featured three). None: the
   * page falls back to goodFor, then the description.
   */
  story?: string;
  /** Things to say to it, as a person would say them ("Squat 3x8 at 80"): its page's "Say it like this". None: no such section. */
  examples?: string[];
  category: TemplateCategory;
  /** A general base (STARTER_TEMPLATES), not a specific case. */
  starter?: boolean;
  spec: TemplateSpec;
};

// ---- builders --------------------------------------------------------------------------------------------------------

type FieldOpts = TemplateField["options"];
const f = (key: string, label: string, type: TemplateField["type"], description: string, options: FieldOpts = {}): TemplateField => ({ key, label, type, description, options });
const choices = (...pairs: [string, string][]): FieldOpts => ({ choices: pairs.map(([value, label]) => ({ value, label })) });
const myr: FieldOpts = { currency: "MYR" };
const now: FieldOpts = { defaultNow: true };
const col = (key: string, label: string, description: string, fields: TemplateField[]): TemplateCollection => ({ key, label, description, fields });
const c = (type: TemplateComponent["type"], title: string, config: Record<string, unknown>): TemplateComponent => ({ type, version: 1, title, config });
const notes = (what = "Anything worth remembering") => f("note", "Note", "text", what);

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

/** Gym running: this month's average pace (minutes per km, as no column holds it), the longest run and the latest runs, each with where it was. */
const runningView: CustomConfig = {
  collection: "runs",
  wide: false,
  queries: [
    { name: "km", kind: "value", aggregate: "sum", field: "distance", period: "month" },
    { name: "minutes", kind: "value", aggregate: "sum", field: "duration", period: "month" },
    { name: "longest", kind: "value", aggregate: "max", field: "distance", period: "month" },
    { name: "latest", kind: "rows", sort: { field: "date", direction: "desc" }, limit: 5 },
  ],
  blocks: [
    { type: "stat", label: "Average pace", value: { op: "div", a: { query: "minutes" }, b: { query: "km" } }, format: "number", sub: "min per km this month", icon: "run" },
    { type: "stat", label: "Longest run", value: { query: "longest" }, format: "auto", sub: "this month", icon: "trophy" },
    { type: "divider" },
    {
      type: "repeat",
      rows: "latest",
      columns: 4,
      layout: "strip",
      items: [
        { type: "text", text: "{date}", muted: true },
        { type: "stat", label: "", value: { field: "distance" }, format: "auto" },
        { type: "text", text: "{duration}" },
        { type: "text", text: "{where}", muted: true },
      ],
      empty: "No runs yet",
    },
  ],
};

/** Gym sessions, newest first: which workout, what was done and for how long. */
const recentSessionsView: CustomConfig = {
  collection: "workouts",
  wide: false,
  queries: [{ name: "latest", kind: "rows", sort: { field: "date", direction: "desc" }, limit: 5 }],
  blocks: [
    {
      type: "repeat",
      rows: "latest",
      columns: 1,
      items: [
        { type: "heading", text: "{workout}" },
        { type: "text", text: "{date} · {duration}", muted: true },
        { type: "text", text: "{exercises}" },
        { type: "text", text: "{gym}", muted: true },
      ],
      empty: "No gym sessions yet",
    },
  ],
};

/** Booth orders today: takings and orders side by side, what is still unpaid (red once any is), and today's pickups. */
const boothTodayView: CustomConfig = {
  collection: "orders",
  wide: false,
  look: { style: "hero", color: "yellow", alert: { when: { value: { query: "unpaid" }, op: "gt", than: { number: 0 } }, color: "red", text: "Unpaid orders" } },
  queries: [
    { name: "revenue", kind: "value", aggregate: "sum", field: "amount", period: "today" },
    { name: "orders", kind: "value", aggregate: "count", period: "today" },
    { name: "unpaid", kind: "value", aggregate: "count", filters: [{ field: "pay_status", op: "eq", value: "unpaid" }] },
    { name: "owed", kind: "value", aggregate: "sum", field: "amount", filters: [{ field: "pay_status", op: "eq", value: "unpaid" }] },
    { name: "pickups", kind: "rows", period: "today", sort: { field: "ordered_at", direction: "asc" }, limit: 8 },
  ],
  blocks: [
    { type: "hero", value: { query: "revenue" }, format: "auto", icon: "cash", eyebrow: "{today}", aside: "All paid", caption: "taken today from {orders} orders" },
    { type: "stat", label: "Unpaid", value: { query: "unpaid" }, format: "number", icon: "alert" },
    { type: "stat", label: "Still owed", value: { query: "owed" }, format: "auto", icon: "money" },
    {
      type: "repeat",
      rows: "pickups",
      columns: 4,
      layout: "strip",
      items: [
        { type: "text", text: "{time}" },
        {
          type: "icon",
          icon: "clock",
          cases: [
            { field: "pay_status", equals: "paid", icon: "check", tone: "ok" },
            { field: "pay_status", equals: "unpaid", icon: "alert", tone: "bad" },
          ],
        },
        { type: "text", text: "{customer}", muted: true },
      ],
      empty: "No orders today",
    },
  ],
};

// ---- the templates ---------------------------------------------------------------------------------------------------

const gym: DefaultTemplate = {
  slug: "gym-dashboard",
  name: "Gym",
  description: "Runs and gym sessions, and every day you trained.",
  goodFor: "People who run and also train at the gym, and want to see both on one page: how often they exercise, how far they run and what they train.",
  category: "health",
  spec: {
    app: { name: "Gym", slug: "gym", description: "Runs and gym sessions, with exercise per day and this week's totals.", icon: "dumbbell", iconColor: "orange", color: "red", themed: true },
    collections: [
      col(
        "workouts",
        "Workouts",
        'One gym session, such as "leg day, 45 minutes" or "chest and triceps at Anytime Fitness, bench press 4 sets of 8": the day, which workout, how many minutes, the exercises with sets and reps, which gym, and notes. Not a run.',
        [
          f("date", "Date", "date", "Day of the session", now),
          f(
            "workout",
            "Workout",
            "select",
            'Which workout or muscle group, e.g. "leg day" is Legs, "push day" is Chest',
            choices(["chest", "Chest"], ["back", "Back"], ["legs", "Legs"], ["shoulders", "Shoulders"], ["arms", "Arms"], ["core", "Core"], ["full_body", "Full body"]),
          ),
          f("duration", "Duration", "number", "Minutes the session took", { unit: "min" }),
          f("exercises", "Exercises", "text", "Exercises done with their sets and reps, e.g. squats 4x8 at 80 kg, lunges 3x12"),
          f("gym", "Gym", "location", 'Which gym, as said, e.g. "Anytime Fitness Bangsar"; otherwise where the phone was'),
          notes("Anything worth remembering about the session"),
        ],
      ),
      col(
        "runs",
        "Runs",
        'One run, outdoors or on a treadmill, such as "five K done, twenty-eight minutes" or "ran 10 km at KLCC Park in an hour": the day, the distance in km, how many minutes it took, where, and notes. Not a gym session.',
        [
          f("date", "Date", "date", "Day of the run", now),
          f("distance", "Distance", "number", 'Distance run in km: "five K" or "5k" is 5, a half marathon is 21.1', { unit: "km" }),
          f("duration", "Duration", "number", 'Minutes the run took: "twenty-eight minutes" is 28, "an hour" is 60', { unit: "min" }),
          f("where", "Where", "location", 'Where the run was, as said, e.g. "Titiwangsa Lake" or "KLCC Park"; otherwise where the phone was'),
          notes("Anything else worth remembering, e.g. how it felt"),
        ],
      ),
    ],
    components: [
      c("summary_card", "Km this week", { collection: "runs", label: "Km run this week", aggregate: "sum", field: "distance", period: "week", compare: "previous" }),
      c("summary_card", "Runs this week", { collection: "runs", label: "Runs this week", aggregate: "count", period: "week", compare: "previous" }),
      c("goal", "Gym sessions this week", { collection: "workouts", aggregate: "count", period: "week", target: 3, style: "ring", label: "Sessions" }),
      c("heatmap", "Exercise per day", { collection: "workouts", layout: "year", dateField: "date", aggregate: "count", also: [{ collection: "runs", dateField: "date" }] }),
      c("custom", "Running", runningView as unknown as Record<string, unknown>),
      c("filter_chips", "Workout", { collection: "workouts", field: "workout" }),
      c("chart", "Km per week", { collection: "runs", kind: "bar", x: { field: "date", bucket: "week" }, y: { aggregate: "sum", field: "distance" } }),
      c("chart", "Gym minutes per week", { collection: "workouts", kind: "bar", x: { field: "date", bucket: "week" }, y: { aggregate: "sum", field: "duration" }, series: "workout", stack: "stacked" }),
      c("leaderboard", "Most trained this month", { collection: "workouts", groupBy: "workout", aggregate: "count", period: "month", limit: 5 }),
      c("custom", "Recent sessions", recentSessionsView as unknown as Record<string, unknown>),
      c("form", "Log workout", { collection: "workouts", submitLabel: "Log workout" }),
      c("form", "Log run", { collection: "runs", submitLabel: "Log run" }),
      c("table", "Recent workouts", { collection: "workouts", columns: ["date", "workout", "duration", "exercises", "gym", "note"], sort: { field: "date", direction: "desc" } }),
      c("table", "Recent runs", { collection: "runs", columns: ["date", "distance", "duration", "where", "note"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

/** Finance's monthly budget: both widgets that read it (the month's total and the per-day limit) carry the same `limit`. */
export const FINANCE_BUDGET = 3000;

const finance: DefaultTemplate = {
  slug: "personal-finance",
  name: "Expenses",
  description: "What you spend this month, where it goes and what adds up.",
  goodFor: "Anyone living on a monthly budget who wants to see at a glance how much is left and what each day cost.",
  story:
    "Aina gets paid on the 25th. By the 18th she's wondering where it all went. Now she says each spend as she pays, and the app adds it up: what's gone, what's left, where it goes, and the small buys that keep adding up.",
  examples: ["Nasi lemak RM8.50", "Grab to the office, 14", "Paid TNB 96", "Dinner 120, split 4", "Teh tarik 2.80, roti canai 1.80", "Shopee 89, shoes", "Salary in, 3,300"],
  category: "money",
  spec: {
    app: { name: "Finance", slug: "finance", description: "Spending against a RM 3,000 monthly budget.", icon: "wallet", iconColor: "green", color: "green", themed: true },
    // Three tables, as the Data page shows them: Expenses (what each spend was), Income (money in) and Budgets (a
    // monthly limit per category). The widgets read Expenses; the budget they measure against is their own `limit`.
    collections: [
      col("expenses", "Expenses", 'Money spent on one thing, such as "nasi lemak RM 8.50 cash" or "Grab to work 14 ringgit": what, how much, which category, how it was paid, the day, where, and a note.', [
        f("item", "What", "text", "What the money was spent on, e.g. groceries"),
        f("amount", "Amount", "currency", "Amount in ringgit, digits only", myr),
        f(
          "category",
          "Category",
          "select",
          "Spending category",
          choices(["food", "Food"], ["transport", "Transport"], ["bills", "Bills"], ["shopping", "Shopping"], ["fun", "Fun"], ["health", "Health"], ["other", "Other"]),
        ),
        f("payment", "Payment", "select", 'How it was paid: "Touch \'n Go" or "GrabPay" is E-wallet, a transfer is Online banking', choices(["cash", "Cash"], ["card", "Card"], ["ewallet", "E-wallet"], ["online_banking", "Online banking"])),
        f("date", "Date", "date", "Day of the spend", now),
        f("merchant", "Merchant", "text", 'The shop or seller, e.g. "Madam Kwan\'s"; empty when not said'),
        f("location", "Location", "location", "Where it was spent, as said; otherwise where the phone was"),
        f("reimbursable", "Reimbursable", "boolean", "Whether someone pays it back (work, a shared bill); false unless said"),
        notes(),
      ]),
      col("income", "Income", 'Money coming in, such as "salary RM 4,500" or "freelance job 800": what, how much, its kind, the day, and a note.', [
        f("source", "What", "text", "Where the money came from, e.g. Salary"),
        f("amount", "Amount", "currency", "Amount in ringgit, digits only", myr),
        f("kind", "Category", "select", "Kind of income", choices(["salary", "Salary"], ["freelance", "Freelance"], ["gift", "Gift"], ["refund", "Refund"], ["other", "Other"])),
        f("date", "Date", "date", "Day it came in", now),
        notes(),
      ]),
      col("budgets", "Budgets", 'A monthly limit for one category, such as "food budget RM 800": the category, the limit, and a note.', [
        f("name", "Budget", "text", 'What the budget is for, e.g. "Food"'),
        f("limit", "Limit", "currency", "The most to spend in a month, in ringgit", myr),
        f(
          "category",
          "Category",
          "select",
          "The spending category it limits",
          choices(["food", "Food"], ["transport", "Transport"], ["bills", "Bills"], ["shopping", "Shopping"], ["fun", "Fun"], ["health", "Health"], ["other", "Other"]),
        ),
        f("date", "From", "date", "The day the budget starts", now),
        notes(),
      ]),
    ],
    components: [
      c("widget", "Spent this month", {
        collection: "expenses",
        kind: "total",
        aggregate: "sum",
        field: "amount",
        period: "month",
        compare: "previous",
        goodDirection: "down",
        status: "trend",
        limit: FINANCE_BUDGET,
        // Home: the figure, the trend and the bar alone (the bar draws the share of the budget). The app page leaves it
        // to Home (the Overview never repeats Home's summary).
        home: { order: 1, caption: [] },
        page: false,
      }),
      c("widget", "Last 7 days", {
        collection: "expenses",
        kind: "daily_bars",
        aggregate: "sum",
        field: "amount",
        days: 7,
        limit: FINANCE_BUDGET,
        status: "per_day_limit",
        home: { order: 2, valueLabels: "today", height: 72 },
        page: { valueLabels: "all", height: 120 },
      }),
      c("widget", "By category", { collection: "expenses", kind: "group_share", groupBy: "category", aggregate: "sum", field: "amount", period: "month", page: { rows: 4 } }),
      c("widget", "Recent transactions", {
        collection: "expenses",
        kind: "entries",
        titleField: "item",
        metaFields: ["category", "payment"],
        trailingField: "amount",
        groupByDay: true,
        page: { rows: 20, bare: true },
      }),
      c("form", "Add expense", { collection: "expenses", submitLabel: "Add expense" }),
      c("form", "Add income", { collection: "income", submitLabel: "Add income" }),
      c("form", "Add budget", { collection: "budgets", submitLabel: "Add budget" }),
      c("table", "All expenses", { collection: "expenses", columns: ["date", "item", "amount", "category", "payment", "note"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

const shop: DefaultTemplate = {
  slug: "shop-sales",
  name: "Shop sales",
  description: "A small shop or stall: today's takings, busy hours, best sellers and catering orders from enquiry to paid.",
  goodFor: "A small shop, stall or home kitchen that takes walk-in and delivery sales, plus the odd catering order.",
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
  goodFor: "One holiday with a fixed budget: what is left day by day, and the itinerary in the same place.",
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
  goodFor: "Someone on daily medication who also wants to keep a few habits going, with a streak to protect.",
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

const workList: DefaultTemplate = {
  slug: "work-list",
  name: "Work list",
  description: "Work tasks by client, due date and status.",
  goodFor: "Anyone juggling work for several projects or clients who wants to see what is due this week and what is stuck.",
  category: "business",
  spec: {
    app: { name: "Work", slug: "work", description: "Work tasks by client, due date and status.", icon: "laptop", iconColor: "blue", color: "blue", themed: true },
    collections: [
      col(
        "tasks",
        "Tasks",
        'One piece of work, such as "send the Acme proposal by Friday, high priority": what it is, the client or project, the due date, how urgent and where it is.',
        [
          f("task", "Task", "text", "What needs doing"),
          f("client", "Client", "text", "Which client or project it is for, e.g. Acme"),
          f("due", "Due", "date", "Day it is due"),
          f("priority", "Priority", "select", "How urgent", choices(["high", "High"], ["medium", "Medium"], ["low", "Low"])),
          f("status", "Status", "select", "Where it is", choices(["todo", "To do"], ["doing", "Doing"], ["waiting", "Waiting"], ["done", "Done"])),
          notes("Anything worth remembering about the task"),
        ],
      ),
    ],
    components: [
      c("summary_card", "Due this week", { collection: "tasks", label: "Due this week", aggregate: "count", period: "week", compare: "previous", goodDirection: "down" }),
      c("upcoming", "Due next", { collection: "tasks", dateField: "due", titleField: "task", subtitleField: "client", statusField: "status", doneValue: "done", overdueDays: 14, limit: 8 }),
      c("kanban", "By status", { collection: "tasks", groupField: "status", titleField: "task", subtitleField: "client", dateField: "due", order: "date_asc", perColumn: 5 }),
      c("leaderboard", "By client", { collection: "tasks", groupBy: "client", aggregate: "count", limit: 6 }),
      c("filter_chips", "Priority", { collection: "tasks", field: "priority" }),
      c("chart", "Tasks by status", { collection: "tasks", kind: "pie", x: { field: "status", bucket: "value" }, y: { aggregate: "count" } }),
      c("form", "Add task", { collection: "tasks", submitLabel: "Add task" }),
      c("table", "All tasks", { collection: "tasks", columns: ["due", "task", "client", "priority", "status"], sort: { field: "due", direction: "asc" } }),
    ],
  },
};

const boothOrders: DefaultTemplate = {
  slug: "booth-orders",
  name: "Booth orders",
  description: "Orders at your stall: today's sales and who still owes.",
  goodFor: "A market stall, booth or pop-up that takes orders ahead or on the day, and needs to know who has paid and what sells.",
  category: "business",
  spec: {
    app: { name: "Booth", slug: "booth", description: "Orders at the booth: today's takings, unpaid orders and top items.", icon: "shopping", iconColor: "amber", color: "yellow", themed: true },
    collections: [
      col(
        "orders",
        "Orders",
        'One order at the booth, such as "Aina, 2 boxes of kuih, RM 24, paid, pick up at 3pm": who ordered, what and how many, the amount, whether it is paid, the pickup time and where the order is.',
        [
          f("ordered_at", "Ordered", "datetime", "When the order was taken", now),
          f("customer", "Customer", "text", "Who ordered"),
          f("item", "Item", "text", "What was ordered"),
          f("qty", "Qty", "number", "How many", { unit: "pcs" }),
          f("amount", "Amount", "currency", "Order total in ringgit, digits only", myr),
          f("pay_status", "Paid", "select", "Paid yet or not", choices(["unpaid", "Not paid"], ["paid", "Paid"])),
          f("time", "Pickup", "text", "When it is picked up, e.g. 15:00"),
          f("status", "Status", "select", "Where the order is", choices(["new", "New"], ["ready", "Ready"], ["done", "Collected"])),
        ],
      ),
    ],
    components: [
      c("custom", "Today at the booth", boothTodayView as unknown as Record<string, unknown>),
      c("summary_card", "Sales this week", { collection: "orders", label: "Sales this week", aggregate: "sum", field: "amount", period: "week", compare: "previous" }),
      c("kanban", "Orders", { collection: "orders", groupField: "status", titleField: "customer", subtitleField: "item", amountField: "amount", sumField: "amount", order: "date_asc", perColumn: 5 }),
      c("leaderboard", "Top items this month", { collection: "orders", groupBy: "item", aggregate: "sum", field: "qty", period: "month", limit: 5 }),
      c("chart", "Sales per day", { collection: "orders", kind: "bar", x: { field: "ordered_at", bucket: "day" }, y: { aggregate: "sum", field: "amount" }, series: "pay_status", stack: "stacked" }),
      c("filter_chips", "Status", { collection: "orders", field: "status" }),
      c("form", "New order", { collection: "orders", submitLabel: "Save order" }),
      c("table", "All orders", { collection: "orders", columns: ["ordered_at", "customer", "item", "qty", "amount", "pay_status", "time", "status"], sort: { field: "ordered_at", direction: "desc" } }),
    ],
  },
};

// ---- starters --------------------------------------------------------------------------------------------------------
// General bases, listed on the Build page: one or two tables of a few plain fields, a form, a table and two to four
// overview cards. Named for the kind of thing tracked, never for one person's numbers (a target is a round default
// to change); the specific templates above are the worked examples.

const app = (name: string, slug: string, description: string, icon: TemplateSpec["app"]["icon"], color: NonNullable<TemplateSpec["app"]["color"]>): TemplateSpec["app"] => ({
  name,
  slug,
  description,
  icon,
  color,
  themed: true,
});

const expenseTracker: DefaultTemplate = {
  slug: "expense-tracker",
  name: "Expense tracker",
  description: "Log what you spend and see where it goes.",
  goodFor: "Anyone who wants to see where money goes: personal spending, a household, or a side business's costs.",
  category: "money",
  starter: true,
  spec: {
    app: app("Expenses", "expenses", "What was spent, on what, and where it goes.", "wallet", "green"),
    collections: [
      col("expenses", "Expenses", "Money spent on one thing: what, how much and which category.", [
        f("date", "Date", "date", "Day of the spend", now),
        f("item", "Item", "text", "What it was for"),
        f("amount", "Amount", "currency", "How much was spent", myr),
        f("category", "Category", "select", "Kind of spend", choices(["food", "Food"], ["transport", "Transport"], ["bills", "Bills"], ["shopping", "Shopping"], ["other", "Other"])),
        notes(),
      ]),
    ],
    components: [
      c("summary_card", "Spent this month", { collection: "expenses", label: "Spent this month", aggregate: "sum", field: "amount", period: "month", compare: "previous", goodDirection: "down" }),
      c("summary_card", "Spent this week", { collection: "expenses", label: "Spent this week", aggregate: "sum", field: "amount", period: "week", compare: "previous", goodDirection: "down" }),
      c("chart", "Where it goes", { collection: "expenses", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }),
      c("chart", "Spent per week", { collection: "expenses", kind: "bar", x: { field: "date", bucket: "week" }, y: { aggregate: "sum", field: "amount" } }),
      c("form", "Add expense", { collection: "expenses", submitLabel: "Add expense" }),
      c("table", "All expenses", { collection: "expenses", columns: ["date", "item", "amount", "category"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

const eventBudget: DefaultTemplate = {
  slug: "event-budget",
  name: "Budget",
  description: "A fixed amount to spend and what is left of it.",
  goodFor: "Anything with a set amount to spend: a trip, a wedding, a renovation, a party or a month's groceries.",
  category: "money",
  starter: true,
  spec: {
    app: app("Budget", "budget", "Spending against a budget of RM 5,000.", "target", "blue"),
    collections: [
      col("spending", "Spending", "Money spent from the budget: what, how much and which part of the plan.", [
        f("date", "Date", "date", "Day of the spend", now),
        f("item", "Item", "text", "What it was for"),
        f("amount", "Amount", "currency", "How much was spent", myr),
        f("category", "Category", "select", "Which part of the budget", choices(["bookings", "Bookings"], ["food", "Food"], ["transport", "Transport"], ["supplies", "Supplies"], ["other", "Other"])),
      ]),
    ],
    components: [
      c("burndown", "Budget left", { collection: "spending", field: "amount", dateField: "date", budget: 5000, period: "month", card: "color" }),
      c("summary_card", "Spent so far", { collection: "spending", label: "Spent so far", aggregate: "sum", field: "amount", period: "all" }),
      c("chart", "By category", { collection: "spending", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }),
      c("form", "Add spend", { collection: "spending", submitLabel: "Add spend" }),
      c("table", "All spending", { collection: "spending", columns: ["date", "item", "amount", "category"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

const savingsGoals: DefaultTemplate = {
  slug: "savings-goals",
  name: "Savings goals",
  description: "Several goals, how far along each one is and which is due first.",
  goodFor: "Saving for more than one thing at once: a holiday, a deposit, an emergency fund, a gift.",
  category: "money",
  starter: true,
  spec: {
    app: app("Savings", "savings", "Savings goals, what is saved and their deadlines.", "piggy_bank", "green"),
    collections: [
      col("goals", "Goals", "Something to save up for: the target, what is saved so far and when it is needed by.", [
        f("goal", "Goal", "text", "What the money is for"),
        f("target", "Target", "currency", "Amount to reach", myr),
        f("saved", "Saved", "currency", "Saved so far", myr),
        f("deadline", "Needed by", "date", "Day the money is needed"),
      ]),
    ],
    components: [
      c("summary_card", "Saved in total", { collection: "goals", label: "Saved across all goals", aggregate: "sum", field: "saved", period: "all" }),
      c("leaderboard", "Saved per goal", { collection: "goals", groupBy: "goal", aggregate: "sum", field: "saved", limit: 6 }),
      c("upcoming", "Next deadlines", { collection: "goals", dateField: "deadline", titleField: "goal", subtitleField: "target", overdueDays: 30, limit: 6 }),
      c("form", "Add goal", { collection: "goals", submitLabel: "Save goal" }),
      c("table", "All goals", { collection: "goals", columns: ["goal", "saved", "target", "deadline"], sort: { field: "deadline", direction: "asc" } }),
    ],
  },
};

const todoList: DefaultTemplate = {
  slug: "todo-list",
  name: "To-do",
  description: "Today's list, what got done this week and what you keep putting off.",
  goodFor: "Keeping on top of tasks at work, at home or for a project, and ticking them off as they get done.",
  story:
    "Priya keeps her life admin in her head until something slips: road tax, the dentist, a parcel to return. Now she says it the moment she thinks of it. Each morning she sees a short list for today, what she got done this week, and the few things she keeps putting off.",
  examples: ["Dentist tomorrow 10am", "Pay TNB by Friday", "Buy cat food, return the Shopee parcel, email the landlord", "Renew road tax end of the month", "Someday fix the wardrobe door", "Called the bank, done"],
  category: "other",
  starter: true,
  spec: {
    // `due` is the table's date field (the first date column, as none defaults to now): entries file by when they are due.
    app: app("To-do", "todo", "Tasks by due date, ticked off when done.", "check", "purple"),
    collections: [
      col("tasks", "Tasks", 'Something to do, such as "call the bank tomorrow at 10" or "pay the TNB bill by Friday": what, whether it is done, its list, when it is due and when it was done.', [
        f("title", "Task", "text", "What needs doing"),
        f("done", "Done", "boolean", "Whether it is done; false for a new task"),
        f("list", "List", "text", 'Which list it belongs to, by a name in Lists, e.g. "Work" or "Personal"; "Personal" unless said'),
        f("due", "Due", "datetime", 'When it is due, with a time when one is said: "tomorrow at 10" is tomorrow 10:00; a day alone is that day'),
        f("done_at", "Done at", "datetime", "When it was done; empty while it is not"),
        notes(),
      ]),
      col("lists", "Lists", 'A list tasks are kept in, such as "Work", "Personal" or "Groceries": its name and what it is for.', [
        f("name", "List", "text", 'The list\'s name, e.g. "Work"'),
        f("date", "Made", "date", "Day the list was made", now),
        notes("What the list is for"),
      ]),
    ],
    components: [
      c("widget", "Today", { collection: "tasks", kind: "open_items", titleField: "title", dueField: "due", doneField: "done", doneAtField: "done_at", status: "overdue", home: { order: 1, rows: 3, unit: " left" }, page: false }),
      c("widget", "Tasks", { collection: "tasks", kind: "item_board", titleField: "title", dueField: "due", doneField: "done", doneAtField: "done_at", page: { bare: true } }),
      c("widget", "Done this week", {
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
      c("form", "Add task", { collection: "tasks", submitLabel: "Add task" }),
      c("form", "Add list", { collection: "lists", submitLabel: "Add list" }),
      c("table", "All tasks", { collection: "tasks", columns: ["due", "title", "done", "done_at", "note"], sort: { field: "due", direction: "asc" } }),
    ],
  },
};

const habitTracker: DefaultTemplate = {
  slug: "habit-tracker",
  name: "Habit tracker",
  description: "Check in each time you keep a habit, with a streak and a weekly goal.",
  goodFor: "Building any daily routine, such as exercise, reading, meditating or journaling, and keeping a streak going.",
  category: "habits",
  starter: true,
  spec: {
    app: app("Habits", "habits", "Habit check-ins with a streak and a weekly goal.", "fire", "yellow"),
    collections: [
      col("check_ins", "Check-ins", "One time a habit was kept: which habit, when and for how long.", [
        f("done_at", "When", "datetime", "When it was done", now),
        f("habit", "Habit", "select", "Which habit", choices(["exercise", "Exercise"], ["read", "Read"], ["meditate", "Meditate"], ["journal", "Journal"], ["other", "Other"])),
        f("minutes", "Minutes", "number", "How long, in minutes", { unit: "min" }),
        notes(),
      ]),
    ],
    components: [
      c("streak", "Streak", { collection: "check_ins" }),
      c("goal", "This week", { collection: "check_ins", aggregate: "count", period: "week", target: 14, style: "ring", label: "Check-ins" }),
      c("heatmap", "A year of check-ins", { collection: "check_ins", layout: "year", dateField: "done_at", aggregate: "count" }),
      c("leaderboard", "Most kept this month", { collection: "check_ins", groupBy: "habit", aggregate: "count", period: "month", limit: 5 }),
      c("form", "Check in", { collection: "check_ins", submitLabel: "Check in" }),
      c("table", "Recent check-ins", { collection: "check_ins", columns: ["done_at", "habit", "minutes", "note"], sort: { field: "done_at", direction: "desc" } }),
    ],
  },
};

const workoutLog: DefaultTemplate = {
  slug: "workout-log",
  name: "Workout log",
  description: "Each workout and its length, against a weekly goal, with a streak.",
  goodFor: "Any kind of exercise, from the gym to runs, sport or yoga, when you want to train regularly.",
  category: "health",
  starter: true,
  spec: {
    app: app("Workouts", "workouts", "Workouts with a weekly goal and streak.", "dumbbell", "red"),
    collections: [
      col("workouts", "Workouts", "One workout: when, what kind, what was done and for how long.", [
        f("done_at", "When", "datetime", "When the workout was", now),
        f("type", "Type", "select", "Kind of workout", choices(["strength", "Strength"], ["cardio", "Cardio"], ["sport", "Sport"], ["mobility", "Mobility"])),
        f("exercise", "Exercise", "text", "What was done, e.g. squats or a 5 km run"),
        f("duration", "Duration", "number", "Minutes spent", { unit: "min" }),
        notes(),
      ]),
    ],
    components: [
      c("goal", "Workouts this week", { collection: "workouts", aggregate: "count", period: "week", target: 4, style: "ring", label: "Workouts" }),
      c("streak", "Workout streak", { collection: "workouts", label: "workout day" }),
      c("summary_card", "Minutes this week", { collection: "workouts", label: "Minutes this week", aggregate: "sum", field: "duration", period: "week", compare: "previous" }),
      c("chart", "Minutes per week", { collection: "workouts", kind: "bar", x: { field: "done_at", bucket: "week" }, y: { aggregate: "sum", field: "duration" }, series: "type", stack: "stacked" }),
      c("form", "Log workout", { collection: "workouts", submitLabel: "Log workout" }),
      c("table", "Recent workouts", { collection: "workouts", columns: ["done_at", "type", "exercise", "duration"], sort: { field: "done_at", direction: "desc" } }),
    ],
  },
};

const foodLog: DefaultTemplate = {
  slug: "food-log",
  name: "Food log",
  description: "Meals and their calories, against a daily limit.",
  goodFor: "Watching what you eat, whether to stay under a calorie target, eat more regularly or plan meals.",
  category: "health",
  starter: true,
  spec: {
    app: app("Food", "food", "Meals and calories against a daily limit.", "coffee", "yellow"),
    collections: [
      col("meals", "Meals", "Something eaten: which meal, what it was and its calories.", [
        f("eaten_at", "When", "datetime", "When it was eaten", now),
        f("meal", "Meal", "select", "Which meal", choices(["breakfast", "Breakfast"], ["lunch", "Lunch"], ["dinner", "Dinner"], ["snack", "Snack"])),
        f("food", "Food", "text", "What was eaten"),
        f("calories", "Calories", "number", "Calories, roughly", { unit: "kcal" }),
      ]),
    ],
    components: [
      c("goal", "Calories today", { collection: "meals", aggregate: "sum", field: "calories", period: "today", target: 2000, direction: "down", style: "gauge", label: "Eaten" }),
      c("chart", "Calories per day", { collection: "meals", kind: "bar", x: { field: "eaten_at", bucket: "day" }, y: { aggregate: "sum", field: "calories" }, series: "meal", stack: "stacked" }),
      c("leaderboard", "Eaten most this month", { collection: "meals", groupBy: "food", aggregate: "count", period: "month", limit: 5 }),
      c("form", "Log food", { collection: "meals", submitLabel: "Log food" }),
      c("table", "Recent meals", { collection: "meals", columns: ["eaten_at", "meal", "food", "calories"], sort: { field: "eaten_at", direction: "desc" } }),
    ],
  },
};

const sleepLog: DefaultTemplate = {
  slug: "sleep-log",
  name: "Sleep log",
  description: "Hours slept each night, your average and the short nights.",
  goodFor: "Finding out whether you really get enough sleep, and spotting the nights you do not.",
  category: "health",
  starter: true,
  spec: {
    app: app("Sleep", "sleep", "Hours slept each night against a target.", "sleep", "purple"),
    collections: [
      col("nights", "Nights", "One night's sleep: the date, how many hours and how it felt.", [
        f("date", "Night of", "date", "Day the night began", now),
        f("hours", "Hours", "number", "Hours slept", { unit: "h" }),
        f("quality", "Quality", "select", "How it felt", choices(["good", "Good"], ["okay", "Okay"], ["poor", "Poor"])),
        notes(),
      ]),
    ],
    components: [
      c("goal", "Nightly average", { collection: "nights", aggregate: "avg", field: "hours", period: "week", target: 8, style: "ring", pace: false, label: "Hours" }),
      c("summary_card", "Average this month", { collection: "nights", label: "Average a night this month", aggregate: "avg", field: "hours", period: "month", compare: "previous" }),
      c("chart", "Hours per night", { collection: "nights", kind: "line", x: { field: "date", bucket: "day" }, y: { aggregate: "avg", field: "hours" } }),
      c("form", "Log night", { collection: "nights", submitLabel: "Log night" }),
      c("table", "Recent nights", { collection: "nights", columns: ["date", "hours", "quality", "note"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

const waterTracker: DefaultTemplate = {
  slug: "water-tracker",
  name: "Water tracker",
  description: "Each drink as you have it, against a daily target.",
  goodFor: "Drinking enough through the day. Works for anything counted daily against a target, like steps or pages.",
  category: "health",
  starter: true,
  spec: {
    app: app("Water", "water", "Drinks through the day against a 2 litre target.", "heart", "blue"),
    collections: [
      col("drinks", "Drinks", "One drink: when, and how much.", [
        f("drank_at", "When", "datetime", "When it was drunk", now),
        f("amount", "Amount", "number", "How much, in ml", { unit: "ml" }),
      ]),
    ],
    components: [
      c("goal", "Today", { collection: "drinks", aggregate: "sum", field: "amount", period: "today", target: 2000, style: "ring", label: "Drunk", card: "color" }),
      c("streak", "Days at target", { collection: "drinks", field: "amount", min: 2000 }),
      c("chart", "Per day", { collection: "drinks", kind: "bar", x: { field: "drank_at", bucket: "day" }, y: { aggregate: "sum", field: "amount" } }),
      c("form", "Add drink", { collection: "drinks", submitLabel: "Add drink" }),
      c("table", "Today's drinks", { collection: "drinks", columns: ["drank_at", "amount"], sort: { field: "drank_at", direction: "desc" } }),
    ],
  },
};

const medicationSchedule: DefaultTemplate = {
  slug: "medication-schedule",
  name: "Medication",
  description: "Each dose, and what is still to take today.",
  goodFor: "Anyone taking medicine or supplements on a schedule, or looking after someone who does.",
  category: "health",
  starter: true,
  spec: {
    app: app("Medication", "medication", "Doses by time, taken or missed.", "clock", "purple"),
    collections: [
      col("doses", "Doses", "One scheduled dose: which medicine, the day and time, and whether it was taken.", [
        f("date", "Date", "date", "Day of the dose", now),
        f("time", "Time", "text", "Scheduled time, e.g. 8:00"),
        f("medicine", "Medicine", "text", "Name of the medicine"),
        f("status", "Status", "select", "Taken, due or missed", choices(["taken", "Taken"], ["due", "Due"], ["missed", "Missed"])),
      ]),
    ],
    components: [
      c("custom", "Today's pills", pillScheduleView as unknown as Record<string, unknown>),
      c("upcoming", "Still to take", { collection: "doses", dateField: "date", titleField: "medicine", subtitleField: "time", statusField: "status", doneValue: "taken", overdueDays: 1, limit: 8 }),
      c("summary_card", "Doses this week", { collection: "doses", label: "Doses this week", aggregate: "count", period: "week", compare: "previous" }),
      c("chart", "Taken and missed", { collection: "doses", kind: "bar", x: { field: "date", bucket: "week" }, y: { aggregate: "count" }, series: "status", stack: "stacked" }),
      c("form", "Log dose", { collection: "doses", submitLabel: "Log dose" }),
      c("table", "Recent doses", { collection: "doses", columns: ["date", "time", "medicine", "status"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

const readingList: DefaultTemplate = {
  slug: "reading-list",
  name: "Reading list",
  description: "Books to read, reading now and finished, on a board.",
  goodFor: "Keeping a list of books to read and seeing how much you get through.",
  category: "other",
  starter: true,
  spec: {
    app: app("Reading", "reading", "Books by status and pages read.", "book", "blue"),
    collections: [
      col("books", "Books", "A book: its title and author, where you are with it and its length.", [
        f("added", "Added", "date", "Day it was added", now),
        f("book", "Title", "text", "Title of the book"),
        f("author", "Author", "text", "Who wrote it"),
        f("status", "Status", "select", "Where you are with it", choices(["to_read", "To read"], ["reading", "Reading"], ["finished", "Finished"])),
        f("pages", "Pages", "number", "Number of pages", { unit: "pages" }),
      ]),
    ],
    components: [
      c("kanban", "Shelf", { collection: "books", groupField: "status", titleField: "book", subtitleField: "author", perColumn: 5 }),
      c("summary_card", "Added this year", { collection: "books", label: "Books added this year", aggregate: "count", period: "year" }),
      c("chart", "Pages per month", { collection: "books", kind: "bar", x: { field: "added", bucket: "month" }, y: { aggregate: "sum", field: "pages" } }),
      c("form", "Add book", { collection: "books", submitLabel: "Add book" }),
      c("table", "All books", { collection: "books", columns: ["book", "author", "status", "pages"], sort: { field: "added", direction: "desc" } }),
    ],
  },
};

const upkeepSchedule: DefaultTemplate = {
  slug: "upkeep-schedule",
  name: "Upkeep schedule",
  description: "Recurring jobs, when each is next due and what upkeep costs.",
  goodFor: "Looking after things that need regular care: a car, the aircon, plants, a water filter, a bike.",
  category: "other",
  starter: true,
  spec: {
    app: app("Upkeep", "upkeep", "Recurring jobs by due date, and their cost.", "tool", "yellow"),
    collections: [
      col("jobs", "Jobs", "One upkeep job: on what, what needs doing, when it is due, its cost and whether it is done.", [
        f("thing", "What", "text", "The thing looked after, e.g. car"),
        f("job", "Job", "text", "What needs doing, e.g. oil change"),
        f("due", "Due", "date", "Day it is due"),
        f("cost", "Cost", "currency", "What it cost", myr),
        f("status", "Status", "select", "Due or done", choices(["due", "Due"], ["done", "Done"])),
      ]),
    ],
    components: [
      c("upcoming", "Coming up", { collection: "jobs", dateField: "due", titleField: "job", subtitleField: "thing", statusField: "status", doneValue: "done", overdueDays: 30, limit: 8 }),
      c("summary_card", "Spent this year", { collection: "jobs", label: "Spent on upkeep this year", aggregate: "sum", field: "cost", period: "year" }),
      c("leaderboard", "Cost by thing", { collection: "jobs", groupBy: "thing", aggregate: "sum", field: "cost", limit: 5 }),
      c("form", "Add job", { collection: "jobs", submitLabel: "Add job" }),
      c("table", "All jobs", { collection: "jobs", columns: ["due", "thing", "job", "cost", "status"], sort: { field: "due", direction: "desc" } }),
    ],
  },
};

const exercise: DefaultTemplate = {
  slug: "exercise",
  name: "Gym",
  description: "Days at the gym, muscles trained and your heaviest sets.",
  goodFor: "Anyone who trains a few times a week and wants to keep a streak going and see their lifts go up.",
  story:
    "Joe trains four days a week, but some weeks he skips legs. Between sets he just says what he did. Now he knows how many days he made it, which muscles he trains most, what each visit costs out of his RM 200, and how heavy his bench is getting.",
  examples: ["Bench, 5 sets of 8. 45, 50, then 55kg", "Squat 3x8 at 80", "Pull-ups, 3 sets: 10, 8, 6", "Chest day: bench 4x8 at 60, pushdowns 3x12 at 25", "Shoulder press 3x10, 20kg dumbbells", "Treadmill 20 minutes"],
  category: "health",
  spec: {
    app: { name: "Exercise", slug: "exercise", description: "Workouts towards 4 a week, and personal bests per lift.", icon: "dumbbell", iconColor: "orange", color: "red", themed: true },
    // Two tables joined by the day: a workout, and the lifts done in it (personal bests, "N exercises" per workout).
    collections: [
      col(
        "workouts",
        "Workouts",
        'One training session, such as "leg day, 50 minutes at Anytime Fitness" or "30 minute run": the day, its name, the muscle group, how many minutes, where, and a note. Not a single lift: those go in Lifts.',
        [
          f("name", "Workout", "text", 'What the session was called, e.g. "Leg day" or "Morning run"'),
          f("duration", "Duration", "number", 'Minutes the session took: "an hour" is 60', { unit: "min" }),
          f(
            "muscle_group",
            "Muscle group",
            "select",
            'Which muscle group it trained: "leg day" is Legs, "push day" is Chest, a run or a swim is Cardio',
            choices(["chest", "Chest"], ["back", "Back"], ["legs", "Legs"], ["shoulders", "Shoulders"], ["arms", "Arms"], ["core", "Core"], ["full_body", "Full body"], ["cardio", "Cardio"], ["mobility", "Mobility"]),
          ),
          f("date", "Date", "date", "Day of the session", now),
          f("where", "Where", "location", 'Where it was, as said, e.g. "Anytime Fitness Bangsar"; otherwise where the phone was'),
          notes("Anything worth remembering about the session"),
        ],
      ),
      // Shown as Exercises; its key stays `lifts`, which the widgets and apps made from earlier versions read.
      col("lifts", "Exercises", 'One exercise in a session, such as "bench press 4 sets of 8 at 60 kg": the exercise, sets, reps, the weight, which workout, and the day.', [
        f("exercise", "Exercise", "text", "The exercise, e.g. Bench press"),
        f("sets", "Sets", "number", 'How many sets: "4 by 8" is 4 sets'),
        f("reps", "Reps", "number", 'Reps per set: "4 by 8" is 8 reps'),
        f("weight", "Weight", "number", "Weight lifted per rep in kg", { unit: "kg" }),
        f("workout", "Workout", "text", 'The session it was part of, e.g. "Push day"'),
        f("date", "Date", "date", "Day it was done", now),
      ]),
      col("goals", "Goals", 'Something to train towards, such as "run 5 km under 30 minutes" or "bench 80 kg": the goal, the target, by when, and whether it is reached.', [
        f("name", "Goal", "text", 'The goal in a few words, e.g. "Bench 80 kg"'),
        f("target", "Target", "number", "The number to reach, e.g. 80"),
        f("date", "Set", "date", "The day the goal was set", now),
        f("by", "By", "date", "The day to reach it by; empty when none was said"),
        f("reached", "Reached", "boolean", "Whether it is reached; false for a new goal"),
        notes(),
      ]),
    ],
    components: [
      c("widget", "This week", {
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
      c("widget", "Last 6 months", {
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
      c("widget", "Personal bests", { collection: "lifts", kind: "top_values", groupBy: "exercise", aggregate: "max", field: "weight", recentDays: 30, page: { rows: 3 } }),
      c("widget", "Recent workouts", {
        collection: "workouts",
        kind: "entries",
        titleField: "name",
        metaFields: ["muscle_group"],
        related: { collection: "lifts", label: "exercises" },
        trailingField: "duration",
        page: { rows: 10, bare: true },
      }),
      c("form", "Log workout", { collection: "workouts", submitLabel: "Log workout" }),
      c("form", "Log exercise", { collection: "lifts", submitLabel: "Log exercise" }),
      c("form", "Add goal", { collection: "goals", submitLabel: "Add goal" }),
      c("table", "All workouts", { collection: "workouts", columns: ["date", "name", "muscle_group", "duration", "where", "note"], sort: { field: "date", direction: "desc" } }),
      c("table", "All lifts", { collection: "lifts", columns: ["date", "exercise", "sets", "reps", "weight", "workout"], sort: { field: "date", direction: "desc" } }),
    ],
  },
};

/** The general bases, in the order the Build page lists them. */
export const STARTER_TEMPLATES: DefaultTemplate[] = [
  expenseTracker,
  eventBudget,
  savingsGoals,
  todoList,
  habitTracker,
  workoutLog,
  foodLog,
  sleepLog,
  waterTracker,
  medicationSchedule,
  readingList,
  upkeepSchedule,
];

/** The specific templates (the gallery's own), in listing order. */
export const SPECIFIC_TEMPLATES: DefaultTemplate[] = [gym, finance, shop, trip, habits, workList, boothOrders];

/**
 * Everything the seed writes: the specific templates, then the starters, then those added later (Work list, Booth
 * orders, and Gym, slug "exercise", one of the three featured), last so the apps scripts/mobile-e2e-seed.ts makes from
 * the others keep their order.
 */
export const DEFAULT_TEMPLATES: DefaultTemplate[] = [gym, finance, shop, trip, habits, ...STARTER_TEMPLATES, workList, boothOrders, exercise];
