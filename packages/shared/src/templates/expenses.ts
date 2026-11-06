/**
 * Expenses as a v2 template (docs/architecture/template-foundation.md section 1): its four tables, setup, engine, the
 * pay month above its four cards (Today, Daily spending, Calendar, Salary breakdown) and a form per open table.
 * Revision 2 is the approved design's v55 (docs/design/expenses-template/poc.html): one pay month, `pm`, moves the
 * header and every card's pager together, from the first pay month to six ahead. Published from the web's
 * src/lib/templates/defaults.ts. Here because the tests of this package and the phone read it too. Nothing that runs on
 * the phone imports it: it reaches an app as a template, through the API.
 */
import type { TemplateSpec } from "./spec";

/** The prototype's tap details on Salary breakdown (`poc.html` COMMIT_TIP, SPENT_TIP). */
const COMMIT_TIP = "Leaves every month on its own date, like rent.";
const SPENT_TIP = "What you pay for day to day, on top of commitments.";

/** Where a pay month stands against today's: its `if`, for words that differ between past, this and later months. */
const PAST = { value: "$page.key", op: "lt", than: "$now.key" };
const THIS = { value: "$page.key", op: "eq", than: "$now.key" };
const LATER = { value: "$page.key", op: "gt", than: "$now.key" };

/**
 * The pay month above the cards, with no card of its own: its name and dates, ‹ › that move every card with it, and
 * ⓘ for its figures in a sheet (`poc.html` pmHead, SHEETS.pm). Older builds leave the sheet out.
 */
export const PAY_MONTH = {
  type: "blocks" as const,
  version: 1,
  title: "Pay month",
  config: {
    key: "pay_month",
    collection: "expenses",
    summary: { figure: "$now.daysLeft", format: "days", caption: "to payday" },
    values: { now: "money.today", page: "money.payMonth" },
    state: {
      info: { type: "bool", default: false },
      pm: { type: "period", default: "current", shared: true },
      calDay: { type: "date", default: null, shared: true },
      showIncome: { type: "bool", default: false, shared: true },
    },
    pages: { by: "payMonth", state: "pm", from: "first", to: 6, onSwipe: [{ do: "set", state: "calDay", to: null }] },
    tree: {
      b: "pager",
      id: "months",
      swipe: false,
      kids: [
        {
          b: "stack",
          id: "month",
          kids: [
            {
              b: "monthHeader",
              id: "head",
              eyebrow: "Pay month",
              text: "{page.title}",
              size: "page",
              info: [{ do: "toggle", state: "info" }],
              arrows: true,
              pill: { text: "{page.from|dayMonth} – {page.to|dayMonth}", tap: [{ do: "openSheet", sheet: "moveStart", pm: "$page.key" }] },
            },
            {
              b: "sheet",
              id: "figures",
              optional: true,
              state: "info",
              text: "{page.title}",
              sub: "{page.from|dayMonth} – {page.to|dayMonth}",
              kids: [
                {
                  b: "keyRows",
                  id: "rows",
                  rows: [
                    { label: "Money in", note: "Salary and anything extra", value: "$page.moneyIn", format: "rm", hiddenUnless: "showIncome", eye: true, if: { not: LATER } },
                    { label: "Money in", note: "Expected on payday", value: "$page.moneyIn", format: "rm", hiddenUnless: "showIncome", eye: true, if: LATER },
                    { label: "Commitments", note: "Leave on their own dates", value: "$page.commitments", format: "rmShort" },
                    { label: "Spent", note: "In {page.name}", value: "$page.spent", format: "rmShort", if: PAST },
                    { label: "Spent", note: "So far this pay month", value: "$page.spent", format: "rmShort", if: THIS },
                    { label: "Spent", note: "Nothing yet", value: "$page.spent", format: "rmShort", if: LATER },
                    { label: "Saving planned", note: "{page.keepPct}% of what's left after commitments", value: "$page.keepAmount", format: "rmShort" },
                  ],
                },
                {
                  b: "tiles",
                  id: "perDay",
                  optional: true,
                  tiles: [
                    { label: "Planned a day", value: "$page.perDay", format: "rm", caption: "Spread over {page.length} days" },
                    { label: "Now a day", value: "$now.limit", format: "rm", caption: "To stay on track", overIf: "$now.pastIt", if: THIS },
                    { label: "Spent a day", value: "$page.spentPerDay", format: "rm", caption: "On average", if: PAST },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

/** Today: what is left to spend today, or how far over it is (`poc.html` todayCard). First on Home. */
export const TODAY_CARD = {
  type: "blocks" as const,
  version: 1,
  title: "Today",
  config: {
    key: "today",
    collection: "expenses",
    home: { order: 1 },
    summary: { figure: "$now.left", format: "rmShort", caption: "left today", overIf: "$now.over", overCaption: "over today" },
    values: { now: "money.today" },
    tree: {
      b: "card",
      id: "card",
      kids: [
        { b: "title", id: "title", text: "Today" },
        { b: "figure", id: "left", value: "$now.left", abs: true, format: "rmShort", overIf: "$now.over", caption: "left today", overCaption: "over today" },
      ],
    },
  },
};

/** Why today's figure isn't the plan's, in her numbers (`poc.html` calcLine). */
const WHY_LINES = [
  { text: "You planned to keep **{now.keepAmount|rm}** ({now.keepPct}%) after commitments." },
  { text: "So you can spend **{now.free|rm}** this month, or **{now.perDay|rm}** a day." },
  { if: { all: [{ not: "$now.firstMonth" }, "$now.hasSpentToday"] }, text: "You've spent **{now.spentBefore|rmShort}** before today." },
  { if: { all: [{ not: "$now.firstMonth" }, { not: "$now.hasSpentToday" }] }, text: "You've spent **{now.spentBefore|rmShort}** so far." },
  { if: { all: [{ not: "$now.firstMonth" }, "$now.pastIt"] }, text: "That's past it, so nothing is left until payday." },
  { if: { all: [{ not: "$now.firstMonth" }, "$now.cutDown"] }, text: "Cut down to **{now.limit|rm}** a day to stay on track." },
  { if: { all: [{ not: "$now.firstMonth" }, "$now.onTrack"] }, text: "You can spend **{now.limit|rm}** a day and stay on track." },
  { if: { all: ["$now.hasSpentToday", "$now.over"] }, text: "Today's **{now.spentToday|rmShort}** puts you **{now.overBy|rmShort}** over." },
  { if: { all: ["$now.hasSpentToday", { not: "$now.over" }] }, text: "Today's **{now.spentToday|rmShort}** leaves **{now.left|rmShort}**." },
];

/**
 * Daily spending: today's limit beside what was planned a day, its reasoning in a sheet (`poc.html` SHEETS.why, inline
 * on older builds), and each day of the pay month on show, spent so far and forecast ahead (`poc.html` dailyCard,
 * dayChart). Second on Home.
 */
export const DAILY_SPENDING = {
  type: "blocks" as const,
  version: 1,
  title: "Daily spending",
  config: {
    key: "daily_spending",
    collection: "expenses",
    home: { order: 2 },
    summary: { figure: "$now.limit", format: "rm", caption: "a day", overIf: "$now.pastIt" },
    values: { now: "money.today", page: "money.payMonth" },
    state: {
      why: { type: "bool", default: false },
      pm: { type: "period", default: "current", shared: true },
      calDay: { type: "date", default: null, shared: true },
    },
    pages: { by: "payMonth", state: "pm", from: "first", to: 6, onSwipe: [{ do: "set", state: "calDay", to: null }] },
    tree: {
      b: "card",
      id: "card",
      kids: [
        { b: "title", id: "title", text: "Daily spending", info: [{ do: "toggle", state: "why" }] },
        {
          b: "sheet",
          id: "why",
          state: "why",
          text: "Why {now.limit|rm} a day",
          kids: [{ b: "lines", id: "whyLines", lines: WHY_LINES }],
          fallback: { b: "reveal", id: "reveal", open: "$state.why", kids: [{ b: "lines", id: "whyInline", lines: WHY_LINES }] },
        },
        { b: "figure", id: "rate", value: "$now.limit", format: "rm", was: "$now.perDay", overIf: "$now.pastIt", caption: "a day" },
        {
          b: "pager",
          id: "months",
          kids: [
            {
              b: "dayColumns",
              id: "chart",
              days: "$page.days",
              zone: "$page.perDay",
              forecast: "$page.forecast",
              caption: "Spent each day since payday",
              pastCaption: "Spent each day in {page.name}",
              futureCaption: "Forecast for {page.name}",
              legend: { actual: "Actual", forecast: "Forecast" },
              tips: { today: "today", actual: "Actual", forecast: "Forecast", later: "To stay on track" },
            },
          ],
        },
      ],
    },
  },
};

/**
 * Calendar: the pay month's dates with their marks; a picked day's date, its cards and what was spent, opening in place
 * into the entries bought, each opening its own (`poc.html` calPage, calSummary, calItemCard, spentCard).
 */
export const CALENDAR = {
  type: "blocks" as const,
  version: 1,
  title: "Calendar",
  config: {
    key: "calendar",
    collection: "expenses",
    summary: { figure: "$now.spent", format: "rmShort", caption: "spent this pay month" },
    values: { now: "money.today", page: "money.payMonth" },
    reads: { bought: { table: "expenses", kind: "days", period: { by: "payMonth", offset: "page" }, sort: { field: "date", direction: "asc" } } },
    state: {
      pm: { type: "period", default: "current", shared: true },
      calDay: { type: "date", default: null, shared: true },
      showIncome: { type: "bool", default: false, shared: true },
    },
    pages: { by: "payMonth", state: "pm", from: "first", to: 6, onSwipe: [{ do: "set", state: "calDay", to: null }] },
    tree: {
      b: "card",
      id: "card",
      kids: [
        { b: "title", id: "title", text: "Calendar" },
        {
          b: "pager",
          id: "months",
          kids: [
            {
              b: "stack",
              id: "month",
              kids: [
                { b: "note", id: "moved", text: "{page.movedNote}", if: "$page.movedFrom" },
                { b: "payCalendar", id: "grid", days: "$page.days", pick: "calDay", marks: true },
                { b: "note", id: "ended", lines: "$page.ended", if: { not: "$state.calDay" } },
                {
                  b: "dayCards",
                  id: "day",
                  days: "$page.days",
                  pick: "calDay",
                  head: "**{item.date|ordinalMonth}** expenses",
                  empty: "Nothing spent",
                  spentLabel: "Spent",
                  spentRows: { rows: "$read.bought", titleField: "item", subField: "category", valueField: "amount", tap: [{ do: "openRow", row: "$item.id" }] },
                  hiddenUnless: "showIncome",
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

/**
 * Salary breakdown: the pay month on show's money in, where it went, and what was spent on (`poc.html` salaryCard). It
 * has no ‹ › of its own: it moves with the pay month.
 */
export const SALARY_BREAKDOWN = {
  type: "blocks" as const,
  version: 1,
  title: "Salary breakdown",
  config: {
    key: "salary_breakdown",
    collection: "expenses",
    summary: { figure: "$now.free", format: "rm", caption: "to spend this pay month" },
    values: { now: "money.today", page: "money.payMonth" },
    reads: {
      cats: { table: "expenses", kind: "series", aggregate: "sum", field: "amount", groupBy: { field: "category", bucket: "value" }, period: { by: "payMonth", offset: "page" } },
    },
    state: {
      pm: { type: "period", default: "current", shared: true },
      showIncome: { type: "bool", default: false, shared: true },
    },
    pages: { by: "payMonth", state: "pm", from: "first", to: 6 },
    tree: {
      b: "card",
      id: "card",
      kids: [
        { b: "title", id: "title", text: "Salary breakdown" },
        {
          b: "pager",
          id: "months",
          swipe: false,
          kids: [
            {
              b: "stack",
              id: "month",
              kids: [
                { b: "hiddenAmount", id: "income", value: "$page.moneyIn", format: "rm", show: "showIncome" },
                {
                  b: "stackedBar",
                  id: "bar",
                  parts: [
                    { label: "Commitments", value: "$page.commitments", tone: "commit" },
                    { label: "Spent", value: "$page.spent", tone: "spend" },
                    { label: "Kept", value: "$page.keptShown", tone: "kept" },
                  ],
                },
                {
                  b: "keyRows",
                  id: "key",
                  rows: [
                    { label: "Commitments", value: "$page.commitments", format: "rmShort", tone: "commit", detail: COMMIT_TIP },
                    { label: "Spent", value: "$page.spent", format: "rmShort", tone: "spend", detail: SPENT_TIP },
                    { label: "Kept", value: "$page.kept", format: "rm", tone: "kept", detail: "Aim: keep at least {page.keepAmount|rm} ({page.keepPct}%) by payday", if: THIS },
                    { label: "Kept", value: "$page.kept", format: "rm", tone: "kept", detail: "Aim: keep at least {page.keepAmount|rm} ({page.keepPct}%)", if: { not: THIS } },
                  ],
                },
                { b: "ring", id: "ring", series: "$read.cats", center: "Spent on", shades: "spend" },
              ],
            },
          ],
        },
      ],
    },
  },
};

const myr = { currency: "MYR" };
const now = { defaultNow: true };

export const EXPENSES_V2: TemplateSpec = {
  specVersion: 2,
  revision: 2,
  layout: {
    fixed: true,
    home: { entries: { table: "expenses", title: "item", value: [{ field: "amount" }], day: "date" } },
  },
  app: { name: "Expenses", slug: "finance", description: "What you can spend each day until your next payday.", icon: "wallet", iconColor: "green", color: "green", themed: true },
  collections: [
    {
      key: "expenses",
      label: "Spending",
      description: 'Money spent, such as "nasi lemak 8.50" or "Grab to the office, 14": what it was, how much, its category and the day.',
      fields: [
        { key: "item", label: "Item", type: "text", description: 'What the money went on, in a few words, e.g. "Nasi lemak"', options: {} },
        { key: "amount", label: "Amount", type: "currency", description: "How much was spent, in ringgit", options: myr },
        {
          key: "category",
          label: "Category",
          type: "select",
          description: "What kind of spending it was: food and drink is Food, Grab or petrol Transport, things bought Shopping, going out Fun, the doctor or a pharmacy Health, anything else Other",
          options: { choices: [{ value: "food", label: "Food" }, { value: "transport", label: "Transport" }, { value: "shopping", label: "Shopping" }, { value: "fun", label: "Fun" }, { value: "health", label: "Health" }, { value: "other", label: "Other" }] },
        },
        { key: "date", label: "Date", type: "date", description: "The day it was spent", options: now },
      ],
      write: "open",
      data: {
        sort: [{ by: "date", dir: "desc" }, { by: "entry", dir: "desc" }],
        columns: [{ field: "item", label: "What" }, { field: "amount", label: "Amount (RM)" }, { field: "category" }, { field: "date" }],
        add: { title: "Add a spend", editTitle: "Edit spend", fields: [{ field: "item", label: "What", placeholder: "Nasi lemak" }, { field: "amount", max: 10000, placeholder: "0.00" }, { field: "category", default: "food" }] },
      },
    },
    {
      key: "income",
      label: "Money in",
      description: 'Money that came in, such as "got 300 for tutoring last month": where it came from, how much and the day.',
      fields: [
        { key: "source", label: "Source", type: "text", description: 'Where the money came from, e.g. "Tutoring"', options: {} },
        { key: "amount", label: "Amount", type: "currency", description: "How much came in, in ringgit", options: myr },
        { key: "date", label: "Date", type: "date", description: "The day it came in", options: now },
      ],
      write: "open",
      signedField: "amount",
      data: {
        sort: [{ by: "date", dir: "desc" }, { by: "entry", dir: "desc" }],
        columns: [{ field: "source", label: "What" }, { field: "amount", label: "Amount (RM)" }, { field: "date" }, { meta: "added_by", label: "Added by" }],
        add: { title: "Add money in", editTitle: "Edit money in", fields: [{ field: "source", label: "What", placeholder: "Bonus" }, { field: "amount", int: true, min: 1, max: 100000 }, { field: "date", default: "today", max: "today" }] },
      },
    },
    {
      key: "commitments",
      label: "Commitments",
      description: "What goes out every month, such as rent, a car loan or money to Mum: what, how much, the day, from when and until when.",
      fields: [
        { key: "what", label: "What", type: "text", description: 'What the commitment is, e.g. "Rent"', options: {} },
        { key: "amount", label: "Amount", type: "currency", description: "How much it is each month, in ringgit", options: myr },
        { key: "day", label: "Day", type: "text", description: 'The day of the month it goes out: "25", or "last" for the last day', options: {} },
        { key: "from", label: "From", type: "date", description: "The pay month it starts in", options: now },
        { key: "until", label: "Until", type: "date", description: "The last pay month it runs in; empty while it goes on", options: {} },
      ],
      write: "locked",
      data: {
        sort: [{ by: "entry", dir: "desc" }],
        columns: [{ field: "what" }, { field: "amount", label: "Amount (RM)" }, { computed: "on", label: "On" }, { field: "from" }, { computed: "until", label: "Until" }],
        lockedAction: "change",
      },
    },
    {
      key: "plan",
      label: "Plan",
      description: "How much of what's left to keep, from a pay month on.",
      fields: [
        { key: "from", label: "From", type: "date", description: "The pay month it starts in", options: now },
        { key: "keep", label: "Keep", type: "number", description: "The share of what's left to keep, in percent", options: { unit: "%" } },
      ],
      write: "locked",
      data: { sort: [{ by: "from", dir: "desc" }], columns: [{ computed: "shown_from", label: "From" }, { computed: "until", label: "Until" }, { field: "keep" }], lockedAction: "change" },
    },
  ],
  engine: {
    kind: "pay_month_money",
    tables: { spending: "expenses", moneyIn: "income", commitments: "commitments", plan: "plan" },
    period: { naming: "ends_in" },
    repeats: [{ name: "Salary", amount: "$answers.salary", day: "$answers.payday", startsPayMonth: true }],
  },
  setup: {
    values: { left: { op: "sub", a: "$answers.salary", b: "$answers.commitments.sum" } },
    checks: [{ value: "$values.left", op: "gt", than: 0, step: "commits", message: "Your commitments come to more than your salary." }],
    writes: [
      { table: "commitments", rows: "$answers.commitments", with: { from: "$engine.firstStart" } },
      { table: "plan", row: { from: "$engine.firstStart", keep: "$answers.keep" } },
    ],
    steps: [
      { id: "salary", kind: "money", answer: "salary", title: "What's your salary?", sub: "What lands in your account each month.", hint: "After EPF and tax.", min: 500, max: 100000 },
      { id: "payday", kind: "dayWheel", answer: "payday", title: "When does it come in?" },
      {
        id: "commits",
        kind: "list",
        answer: "commitments",
        title: "Your monthly commitments",
        sub: "Rent, loans, family, instalments.",
        columns: ["what", "amount", "day", "until"],
        hint: "Give it a name, like Insurance.",
        tally: { from: "$answers.salary", firstLabel: "Salary", label: "Left", shortLabel: "Short by" },
        change: { tallyFrom: "$money.next.in", firstLabel: "Money in", allowShort: true },
      },
      { id: "keep", kind: "percent", answer: "keep", title: "How much of the {values.left|rm} do you want to keep?", options: [10, 20, 30, 40], default: 20, labels: ["Keep", "Spend"] },
      {
        id: "ready",
        kind: "summary",
        lead: "You can spend",
        figure: "$money.perDay",
        unit: "a day until your next payday",
        cta: "Start",
        rows: [
          { label: "Salary", value: "$answers.salary" },
          { label: "Commitments", value: "$money.commitments", minus: true },
          { label: "Keep {answers.keep}%", value: "$money.keepAmount", minus: true },
          { label: "To spend", value: "$money.free", total: true },
        ],
      },
    ],
  },
  change: {
    rows: [
      { title: "Extra money, just once", sub: "A side job, a bonus", opens: "addMoney" },
      { title: "Money every month", sub: "{money.sourcesLine}", opens: "sources" },
      { title: "My commitments", sub: "{now.commitments|rm} a month", path: ["commits", "when"] },
      { title: "How much I keep", sub: "{now.keepPct}% of what's left", path: ["keep", "when"] },
    ],
  },
  components: [
    PAY_MONTH,
    TODAY_CARD,
    DAILY_SPENDING,
    CALENDAR,
    SALARY_BREAKDOWN,
    { type: "form", version: 1, title: "Add a spend", config: { collection: "expenses", submitLabel: "Add spend" } },
    { type: "form", version: 1, title: "Add money in", config: { collection: "income", submitLabel: "Add money in" } },
  ],
};

/** The template page's words (`poc.html` SCREENS.template). */
export const AINA_STORY = "Aina earns **RM 3,300** a month. **RM 2,030** of it goes to rent, her Myvi loan, PTPTN and her mum. She sees what is left to spend each day until her next payday.";
export const AINA_EXAMPLES = ["Nasi lemak 8.50", "Grab to the office, 14", "Got 300 for tutoring last month"];
