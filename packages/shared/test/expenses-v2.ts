/**
 * Expenses as a v2 template (docs/architecture/template-foundation.md section 1): its four tables, setup, engine and a
 * form per open table, and nothing else yet. The cards come with the blocks (PR 16). Not seeded: PR 37 publishes it.
 * The web's tests and the setup route's tests read it too.
 */
import type { TemplateSpec } from "../src/templates/spec";

const myr = { currency: "MYR" };
const now = { defaultNow: true };

export const EXPENSES_V2: TemplateSpec = {
  specVersion: 2,
  revision: 1,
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
          description: "What kind of spending it was: food and drink is Food, Grab or petrol Transport, anything else Other",
          options: { choices: [{ value: "food", label: "Food" }, { value: "transport", label: "Transport" }, { value: "other", label: "Other" }] },
        },
        { key: "date", label: "Date", type: "date", description: "The day it was spent", options: now },
      ],
      write: "open",
      data: {
        sort: [{ by: "date", dir: "desc" }, { by: "entry", dir: "desc" }],
        columns: [{ field: "item" }, { field: "amount", label: "Amount (RM)" }, { field: "category" }, { field: "date" }],
        add: { title: "Add a spend", editTitle: "Edit spend", fields: [{ field: "item", placeholder: "Nasi lemak" }, { field: "amount", max: 10000, placeholder: "0.00" }, { field: "category", default: "food" }] },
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
        columns: [{ field: "source" }, { field: "amount", label: "Amount (RM)" }, { field: "date" }, { meta: "added_by", label: "Added by" }],
        add: { title: "Add money in", editTitle: "Edit money in", fields: [{ field: "source", placeholder: "Bonus" }, { field: "amount", int: true, min: 1, max: 100000 }, { field: "date", default: "today", max: "today" }] },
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
        columns: ["what", "amount", "day"],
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
  components: [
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
