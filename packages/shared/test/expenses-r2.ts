// Expenses' cards as revision 2 of the template had them (packages/shared/src/templates/expenses.ts before revision 3,
// prototype v55), frozen: an app set up from revision 2 holds these in its components until it is upgraded, so the
// checks and the phone's blocks must still take them. Revision 3 left Salary breakdown as it was.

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
