/**
 * Expenses as a v2 template (docs/architecture/template-foundation.md section 1): its four tables, setup, engine, its
 * three cards (Daily spending, Calendar, Salary breakdown) and a form per open table. Not seeded: PR 37 publishes it.
 * The web's tests and the setup route's tests read it too.
 */
import type { TemplateSpec } from "../src/templates/spec";

/** The prototype's tap details on Salary breakdown (`poc.html:1452`). */
const COMMIT_TIP = "Leaves every month on its own date, like rent.";
const SPENT_TIP = "What you pay for day to day, on top of commitments.";

/** Daily spending, whole, as section 2 of the design has it. */
export const DAILY_SPENDING = {
  type: "blocks" as const,
  version: 1,
  title: "Daily spending",
  config: {
    key: "daily_spending",
    collection: "expenses",
    home: { order: 1 },
    summary: { figure: "$now.left", format: "rmShort", caption: "left today", overIf: "$now.over", overCaption: "over today" },
    values: { now: "money.today", page: "money.payMonth" },
    state: {
      why: { type: "bool", default: false },
      dayPm: { type: "period", default: "current", shared: true },
      dayPick: { type: "date", default: null, shared: true },
    },
    pages: { by: "payMonth", state: "dayPm", from: "first", to: "current", onSwipe: [{ do: "set", state: "dayPick", to: null }] },
    tree: {
      b: "card",
      id: "card",
      kids: [
        { b: "title", id: "title", text: "Daily spending", info: [{ do: "toggle", state: "why" }] },
        {
          b: "reveal",
          id: "reveal",
          open: "$state.why",
          kids: [
            {
              b: "lines",
              id: "why",
              lines: [
                { text: "You planned to keep **{now.keepAmount|rm}** ({now.keepPct}%) after commitments." },
                { text: "So you can spend **{now.free|rm}** this month, or **{now.perDay|rm}** a day." },
                { if: { all: [{ not: "$now.firstMonth" }, "$now.hasSpentToday"] }, text: "You've spent **{now.spentBefore|rmShort}** before today." },
                { if: { all: [{ not: "$now.firstMonth" }, { not: "$now.hasSpentToday" }] }, text: "You've spent **{now.spentBefore|rmShort}** so far." },
                { if: { all: [{ not: "$now.firstMonth" }, "$now.pastIt"] }, text: "That's past it, so nothing is left until payday." },
                { if: { all: [{ not: "$now.firstMonth" }, "$now.cutDown"] }, text: "Cut down to **{now.limit|rmShort}** a day to stay on track." },
                { if: { all: [{ not: "$now.firstMonth" }, "$now.onTrack"] }, text: "You can spend **{now.limit|rmShort}** a day and stay on track." },
                { if: { all: ["$now.hasSpentToday", "$now.over"] }, text: "Today's **{now.spentToday|rmShort}** puts you **{now.overBy|rmShort}** over." },
                { if: { all: ["$now.hasSpentToday", { not: "$now.over" }] }, text: "Today's **{now.spentToday|rmShort}** leaves **{now.left|rmShort}**." },
              ],
            },
          ],
        },
        {
          b: "figure",
          id: "left",
          value: "$now.left",
          abs: true,
          format: "rmShort",
          overIf: "$now.over",
          caption: "left today",
          overCaption: "over today",
          dotted: true,
          tap: [{ do: "toggle", state: "why" }],
        },
        { b: "meter", id: "bar", share: "$now.leftShare", overIf: "$now.over" },
        {
          b: "pager",
          id: "months",
          kids: [
            {
              b: "dayColumns",
              id: "chart",
              days: "$page.days",
              line: "$page.perDay",
              pick: "dayPick",
              caption: "Spent each day since payday",
              pastCaption: "Spent each day in {page.name}",
              tips: { today: "today", empty: "Nothing yet", later: "Still to come", line: "Recommended a day\n{page.free|rm} to spend ÷ {page.length} days" },
            },
          ],
        },
      ],
    },
  },
};

/** Calendar: this pay month's dates with their marks, a day's cards, its Daily limit, and `Spent ›` to Daily spending. */
export const CALENDAR = {
  type: "blocks" as const,
  version: 1,
  title: "Calendar",
  config: {
    key: "calendar",
    collection: "expenses",
    summary: { figure: "$now.spentToday", format: "rmShort", caption: "spent today" },
    values: { now: "money.today", page: "money.payMonth" },
    state: {
      calPm: { type: "period", default: "current" },
      calDay: { type: "date", default: null },
      showIncome: { type: "bool", default: false, shared: true },
      dayPm: { type: "period", default: "current", shared: true },
      dayPick: { type: "date", default: null, shared: true },
    },
    pages: { by: "payMonth", state: "calPm", from: "first", to: 6, onSwipe: [{ do: "set", state: "calDay", to: null }] },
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
                { b: "monthHeader", id: "head", text: "{page.name} {page.year}", arrows: true, pill: { text: "{page.from|dayMonth} – {page.to|dayMonth}", tap: [{ do: "openSheet", sheet: "moveStart", pm: "$page.key" }] } },
                { b: "note", id: "moved", text: "{page.movedNote}", if: "$page.movedFrom" },
                { b: "payCalendar", id: "grid", days: "$page.days", pick: "calDay", marks: true },
                {
                  b: "keyRows",
                  id: "key",
                  if: { not: "$state.calDay" },
                  rows: [
                    { label: "Money in", value: "$page.moneyInShown", format: "rmShort", tone: "in", sign: "plus", hiddenUnless: "showIncome" },
                    { label: "Commitments", value: "$page.commitments", format: "rmShort", tone: "commit", sign: "minus", detail: COMMIT_TIP },
                    { label: "Spent", value: "$page.spent", format: "rmShort", tone: "spend", sign: "minus", detail: SPENT_TIP, if: "$page.spent" },
                  ],
                },
                { b: "note", id: "ended", lines: "$page.ended", if: { not: "$state.calDay" } },
                {
                  b: "dayCards",
                  id: "day",
                  days: "$page.days",
                  pick: "calDay",
                  empty: "Nothing spent",
                  spentLabel: "Spent",
                  hiddenUnless: "showIncome",
                  spentTap: [
                    { do: "set", state: "dayPick", to: "$item.date" },
                    { do: "scrollTo", component: "daily_spending" },
                    { do: "set", state: "dayPm", to: "$page.key" },
                  ],
                },
                { b: "limitBar", id: "limit", days: "$page.days", pick: "calDay", label: "Daily limit", tip: "What was left that morning ÷ days to payday" },
              ],
            },
          ],
        },
      ],
    },
  },
};

/** Salary breakdown: a pay month's money in, where it went, and what was spent on, stepped by arrows only. */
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
      salPm: { type: "period", default: "current" },
      showIncome: { type: "bool", default: false, shared: true },
    },
    pages: { by: "payMonth", state: "salPm", from: "first", to: "current" },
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
                { b: "monthHeader", id: "head", text: "{page.name} {page.year}", arrows: true },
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
                    { label: "Kept", value: "$page.kept", format: "rm", tone: "kept", detail: "Aim: keep at least {page.keepAmount|rm} ({page.keepPct}%) by payday", if: { value: "$page.key", op: "eq", than: "$now.key" } },
                    { label: "Kept", value: "$page.kept", format: "rm", tone: "kept", detail: "Aim: keep at least {page.keepAmount|rm} ({page.keepPct}%)", if: { value: "$page.key", op: "neq", than: "$now.key" } },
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
  revision: 1,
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
          { label: "Commitments", value: "$answers.commitments.sum", minus: true },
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
    DAILY_SPENDING,
    CALENDAR,
    SALARY_BREAKDOWN,
    { type: "form", version: 1, title: "Add a spend", config: { collection: "expenses", submitLabel: "Add spend" } },
    { type: "form", version: 1, title: "Add money in", config: { collection: "income", submitLabel: "Add money in" } },
  ],
};

/** Aina's answers, as the prototype's sample has them (README: salary RM 3,300, commitments RM 2,030, keep 20%). */
export const AINA_ANSWERS = {
  salary: 3300,
  payday: 25,
  commitments: [
    { what: "Rent", amount: 750, day: 1 },
    { what: "Myvi loan", amount: 580, day: 5 },
    { what: "To Mum", amount: 300, day: 25 },
    { what: "Phone", amount: 100, day: 10 },
    { what: "Insurance", amount: 200, day: 15 },
    { what: "PTPTN", amount: 100, day: "last" },
  ],
  keep: 20,
};

/** The template page's words (`poc.html` SCREENS.template). */
export const AINA_STORY = "Aina earns **RM 3,300** a month. **RM 2,030** of it goes to rent, her Myvi loan, PTPTN and her mum. She sees what is left to spend each day until her next payday.";
export const AINA_EXAMPLES = ["Nasi lemak 8.50", "Grab to the office, 14", "Got 300 for tutoring last month"];
