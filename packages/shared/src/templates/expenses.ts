/**
 * Expenses as a v2 template (docs/architecture/template-foundation.md section 1): its four tables, setup, engine, the
 * pay month above its cards (Spending breakdown, Calendar, Salary breakdown, Daily spending; revision 9 took out Today)
 * and a form per open table.
 * Revision 2 is the approved design's v55 (docs/design/expenses-template/poc.html): one pay month, `pm`, moves the
 * header and every card's pager together, from the first pay month to six ahead. Revision 3 is v69: the pay month as a
 * sentence, on Home too; the reasoning in two sentences; the calendar in To-do's design. Revision 9 is board v93's pay
 * month sentence: "This pay month", plain dates, no full stops. Published from the web's
 * src/lib/templates/defaults.ts. Here because the tests of this package and the phone read it too. The phone takes only
 * EXPENSES_SLUG and EXPENSES_LATER from it (round 93); the template reaches an app through the API.
 */
import { CURRENCY_CODES, DEFAULT_CURRENCY } from "../money/currency";
import type { HomeCardConfig, NotifyConfig } from "../notify/rules";
import { NOTE_MAX, type TemplateSpec } from "./spec";

/** The prototype's tap details on Salary breakdown (`poc.html` COMMIT_TIP, SPENT_TIP). */
const COMMIT_TIP = "Leaves every month on its own date, like rent.";
const SPENT_TIP = "What you pay for day to day, on top of commitments.";

/** Where a pay month stands against today's: its `if`, for words that differ between past, this and later months. */
const PAST = { value: "$page.key", op: "lt", than: "$now.key" };
const THIS = { value: "$page.key", op: "eq", than: "$now.key" };
const LATER = { value: "$page.key", op: "gt", than: "$now.key" };

/** Whether the pay month's savings are a share of anything: none when nothing is left after commitments. */
const HAS_SHARE = { value: "$page.keepPct", op: "gt", than: 0 };

/** A pay month's dates, short in its chip ("25 Oct – 24 Nov", board v93: no ordinals), in full when read out. */
const PM_DATES = "{page.from|dayMonth} – {page.to|dayMonth}";
const PM_DATES_SAID = "{page.from|ordinalMonth} to {page.to|ordinalMonth}, change the start";
/** The dates' chip moves the pay month's start. */
const MOVE_START = [{ do: "openSheet", sheet: "moveStart", pm: "$page.key" }];

/**
 * The pay month above the cards, with no card of its own, as one sentence in To-do's summary type (board v93 pmSum,
 * rounds 52 and 61 to 65): "This pay month [25 Oct – 24 Nov] you've spent [RM 806]", then, this pay month only,
 * "You're on track" or "RM 108 over plan so far", with no full stops. The dates' chip moves its start; the amount's opens its figures in a sheet (SHEETS.pm). Months
 * move by the chart's or the calendar's swipe and the calendar's ‹ ›. First on Home, where either chip opens the page.
 * Older builds draw revision 2's header in its place, and leave the sheet out.
 */
export const PAY_MONTH = {
  type: "blocks" as const,
  version: 1,
  title: "Pay month",
  config: {
    key: "pay_month",
    collection: "expenses",
    home: { order: 1 },
    summary: { figure: "$now.daysLeft", format: "days", caption: "to payday" },
    values: { now: "money.today", page: "money.payMonth" },
    state: {
      // Shared (revision 10): Calendar's ⓘ opens this sheet too (board round 78, calHeadInner's `pm-info`).
      info: { type: "bool", default: false, shared: true },
      pm: { type: "period", default: "current", shared: true },
      calDay: { type: "date", default: null, shared: true },
      showIncome: { type: "bool", default: true, shared: true },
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
              b: "sentence",
              id: "say",
              parts: [
                // Round 93 (founder: "This Dec pay month for example"): named by the month it ends in, as the earlier
                // ones are; a page read before `short` was sent says it plainly.
                { text: "This {page.short} pay month", if: { all: [THIS, "$page.short"] } },
                { text: "This pay month", if: { all: [THIS, { not: "$page.short" }] } },
                { text: "{page.name}'s pay month", if: PAST },
                { text: "{page.name}'s pay month is", if: LATER },
                { text: PM_DATES, chip: "plain", label: PM_DATES_SAID, tap: MOVE_START },
                { text: "you've spent", if: THIS },
                { text: "you spent", if: PAST },
                { text: "{page.spent|rmShort}", chip: "accent", tap: [{ do: "toggle", state: "info" }], if: { not: LATER } },
                { text: "You're on track", line: true, if: { all: [THIS, "$now.onTrack"] } },
                { text: "{now.overPlan|rm} over plan so far", line: true, if: { all: [THIS, { not: "$now.onTrack" }] } },
              ],
              fallback: {
                b: "monthHeader",
                id: "head",
                eyebrow: "Pay month",
                text: "{page.title}",
                size: "page",
                info: [{ do: "toggle", state: "info" }],
                arrows: true,
                pill: { text: "{page.from|dayMonth} – {page.to|dayMonth}", tap: MOVE_START },
              },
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
                    { label: "Money in", note: "Salary and additional income", value: "$page.moneyIn", format: "rm", hiddenUnless: "showIncome", eye: true, if: { not: LATER } },
                    { label: "Money in", note: "Expected on payday", value: "$page.moneyIn", format: "rm", hiddenUnless: "showIncome", eye: true, if: LATER },
                    { label: "Commitments", note: "Leave on their own dates", value: "$page.commitments", format: "rmShort" },
                    { label: "Spent", note: "In {page.name}", value: "$page.spent", format: "rmShort", if: PAST },
                    { label: "Spent", note: "So far this {page.short} pay month", value: "$page.spent", format: "rmShort", if: { all: [THIS, "$page.short"] } },
                    { label: "Spent", note: "So far this pay month", value: "$page.spent", format: "rmShort", if: { all: [THIS, { not: "$page.short" }] } },
                    { label: "Spent", note: "Nothing yet", value: "$page.spent", format: "rmShort", if: LATER },
                    // Board SHEETS.pm (v88, round 75b): with nothing left after commitments, no share to name.
                    { label: "Planned savings", note: "{page.keepPct}% of what's left after commitments", value: "$page.keepAmount", format: "rmShort", if: HAS_SHARE },
                    { label: "Planned savings", note: "Your plan", value: "$page.keepAmount", format: "rmShort", if: { not: HAS_SHARE } },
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

/**
 * Today: what is left to spend today, or how far over it is (`poc.html` todayCard). Revision 9 leaves it out (board round
 * 51: the poster on Home says it); kept for the revisions before, whose apps still hold it until they're upgraded.
 */
export const TODAY_CARD = {
  type: "blocks" as const,
  version: 1,
  title: "Today",
  config: {
    key: "today",
    collection: "expenses",
    home: { order: 2 },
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

/** Each condition of the reasoning's second sentence: what was spent, then what it takes now, then today's. */
const AFTER_FIRST = { not: "$now.firstMonth" };
const SO_FAR = { not: "$now.hasSpentToday" };
const SPENT = "You've spent **{now.spentBefore|rmShort}**";
const NOW = [
  { if: "$now.pastIt", text: "past it, so nothing is left until payday" },
  { if: "$now.cutDown", text: "so cut down to **{now.limit|rm}** a day to stay on track" },
  { if: "$now.onTrack", text: "so you can spend **{now.limit|rm}** a day and stay on track" },
];
const TODAYS = [
  { if: "$now.over", text: "today's **{now.spentToday|rmShort}** puts you **{now.overBy|rmShort}** over" },
  { if: { not: "$now.over" }, text: "today's **{now.spentToday|rmShort}** leaves **{now.left|rmShort}**" },
];

/**
 * Why today's figure isn't the plan's, in her numbers (`poc.html` v69 calcLine), as two sentences in the summary's type,
 * each figure a soft chip: what she set out to do, then what has happened and what it takes now. A first month says
 * only the first, with today's after it.
 */
const WHY_LINES = [
  { text: "Your balance after commitments is **{now.afterCommitments|rm}** and you save **{now.keepAmount|rm}** of it, so you can spend **{now.free|rm}** this month, or **{now.perDay|rm}** a day." },
  ...TODAYS.map((t) => ({ if: { all: ["$now.firstMonth", "$now.hasSpentToday", t.if] }, text: `${t.text.replace("today's", "Today's")}.` })),
  ...NOW.map((n) => ({ if: { all: [AFTER_FIRST, SO_FAR, n.if] }, text: `${SPENT} so far, ${n.text}.` })),
  ...NOW.flatMap((n) => TODAYS.map((t) => ({ if: { all: [AFTER_FIRST, "$now.hasSpentToday", n.if, t.if] }, text: `${SPENT} before today, ${n.text}, and ${t.text}.` }))),
];

/**
 * Daily spending: today's limit beside what was planned a day, its reasoning in a sheet (`poc.html` SHEETS.why, inline
 * on older builds), and each day of the pay month on show up to today, as a line (`poc.html` dailyCard, dayChart, fcA2),
 * with the commitments paid so far as a small step line under it (cmChart). Third on Home.
 */
export const DAILY_SPENDING = {
  type: "blocks" as const,
  version: 1,
  title: "Daily spending",
  config: {
    key: "daily_spending",
    collection: "expenses",
    home: { order: 3 },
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
          kids: [{ b: "lines", id: "whyLines", lines: WHY_LINES, style: "sentence" }],
          fallback: { b: "reveal", id: "reveal", open: "$state.why", kids: [{ b: "lines", id: "whyInline", lines: WHY_LINES }] },
        },
        // Below plan, underlined in yellow (revision 10, board round 77); past it, red.
        { b: "figure", id: "rate", value: "$now.limit", format: "rm", was: "$now.perDay", overIf: "$now.pastIt", warnIf: "$now.cutDown", caption: "a day" },
        {
          b: "pager",
          id: "months",
          kids: [
            // Board v127 (rounds 95 and 97, fcA2 and cmChart): what was spent each day up to today as a line with a
            // light shade under it, no forecast; the plan a day dotted across; the commitments paid so far as a small
            // step line under it; a pay month still to come draws nothing and says so.
            {
              b: "dayColumns",
              id: "chart",
              days: "$page.days",
              plan: "$page.perDay",
              caption: "Spent each day since payday",
              pastCaption: "Spent each day in {page.name}",
              futureCaption: "Nothing spent yet",
              key: { spent: "Spent", plan: "Plan a day" },
              paid: { caption: "Commitments paid so far", pastCaption: "Commitments paid", futureCaption: "Commitments to pay" },
              tips: { today: "today", before: "Before setup, counted on plan" },
            },
          ],
        },
      ],
    },
  },
};

/**
 * Calendar (`poc.html` v88 calendarCard, calHeadInner, calPage, SHEETS["exp-day"]; rounds 59 to 66): one row of the pay
 * month's dates ("25 Oct – 24 Nov") with ‹ › that step the pay months, and under it "Heatmap | Activity" (Heatmap each
 * time the page opens). Heatmap fills each day by what it spent over the month's daily plan; Activity marks money in,
 * commitments and spending with a dot each. The day in focus sits on a soft blue disc. A tap on a day opens it in a sheet:
 * money in over "Total salary", the commitments, and every entry bought that day over "Total spent", each opening its
 * own. Under the grid only what has ended. An older build draws revision 7's grid with its signs, the cards inline.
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
      showIncome: { type: "bool", default: true, shared: true },
      // The pay month's sheet, which the title's ⓘ opens (PAY_MONTH draws it).
      info: { type: "bool", default: false, shared: true },
      // The calendar's view: back to the Heatmap each time the page opens (a text state, as resetPeriods clears them).
      calView: { type: "text", default: "heat" },
    },
    pages: { by: "payMonth", state: "pm", from: "first", to: 6, onSwipe: [{ do: "set", state: "calDay", to: null }] },
    tree: {
      b: "card",
      id: "card",
      kids: [
        {
          b: "pager",
          id: "months",
          kids: [
            {
              b: "stack",
              id: "month",
              kids: [
                // `.wk-head` (board round 78, calHeadInner): "Calendar" and its ⓘ, which opens the pay month's sheet, ‹ ›
                // on the same row, then the switch (`.cv-seg`). The dates are read out, not shown. An older build draws
                // `text` and ‹ ›.
                {
                  b: "monthHeader",
                  id: "head",
                  title: "Calendar",
                  info: [{ do: "set", state: "info", to: true }],
                  text: "{page.from|dayMonth} – {page.to|dayMonth}",
                  size: "title",
                  year: true,
                  arrows: true,
                  views: {
                    state: "calView",
                    options: [
                      { key: "heat", label: "Heatmap" },
                      { key: "act", label: "Activity" },
                    ],
                  },
                },
                { b: "note", id: "moved", text: "{page.movedNote}", if: "$page.movedFrom" },
                // `.cal-wd`, `.cal-grid`, `.cd.sp1` to `.sp3`, `.cm`, `.ck-heat`, `.ck-act`.
                {
                  b: "payCalendar",
                  id: "grid",
                  days: "$page.days",
                  pick: "calDay",
                  marks: true,
                  weekdays: "plain",
                  view: "calView",
                  // Revision 10 (board round 78, heatKey): the key in percentages of the steps; `words` for an older build.
                  // From round 80 the phone draws this percent key in four steps (render/calendar.ts HEAT_CUTS), and these
                  // `steps` are the builds' before it.
                  heat: { per: "$page.perDay", steps: [0.5, 1], label: "Spent of daily plan:", words: ["Under half", "Half to full", "Over plan"], percent: true },
                  key: [
                    { label: "Money in", tone: "in", sign: "plus" },
                    { label: "Commitments", tone: "commit", sign: "minus" },
                    { label: "Spent", tone: "spend", sign: "minus" },
                  ],
                },
                { b: "note", id: "ended", lines: "$page.ended" },
                // SHEETS["exp-day"]: moneyCard, commitCard, spentCard. An older build draws them inline.
                {
                  b: "dayCards",
                  id: "day",
                  days: "$page.days",
                  pick: "calDay",
                  in: "sheet",
                  today: "Today",
                  empty: "Nothing spent",
                  // Round 93's empty words (board v120 calDayBody): a day with nothing at all, and one that can't have
                  // spending, with no commitments on it.
                  emptyDay: "No spending",
                  nothing: "No commitments",
                  add: "Add a spend",
                  spentLabel: "Spent",
                  spentRows: { rows: "$read.bought", titleField: "item", subField: "category", valueField: "amount", tap: [{ do: "openRow", row: "$item.id" }] },
                  total: "Total spent",
                  commitTotal: "Total commitments",
                  moneyTotal: "Total money in",
                  salaryTotal: "Total salary",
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

/** A finished pay month's Kept, else what it overspent. */
const KEPT = { value: "$page.kept", op: "gte", than: 0 };

/**
 * Salary breakdown: the pay month on show's money in, then where it went (`poc.html` salaryCard, bkCard). It has no ‹ ›
 * of its own: it moves with the pay month. One thin bar, then the rows as a tree (revision 10, board rounds 75b to 77).
 * Revision 11 (board rounds 81b and 82, bkParts, bkBar): three parents, Commitments, To spend and To save. To spend is
 * what is spent plus what is still free, one part of the bar, and opens to "Already spent" and "Remaining free to
 * spend", its part then splitting in two; To save reads "RM 120 of 200" once spending eats into it. Spent is one
 * colour: its categories are Spending breakdown's. A later month's To spend has no rows; a finished one says what was
 * Spent and what it Kept (or Overspent), over what the plan was. An older build draws To spend's `value` as one row,
 * and one that doesn't know the block draws revision 9's bar and key rows.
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
    state: {
      pm: { type: "period", default: "current", shared: true },
      // The salary shown until the eye hides it (revision 12, board round 87), on every card that shares it.
      showIncome: { type: "bool", default: true, shared: true },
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
                  b: "breakdown",
                  id: "tree",
                  days: "$page.days",
                  rows: [
                    { label: "Commitments", value: "$page.commitments", format: "rmShort", tone: "commit", kids: "commitments" },
                    {
                      label: "To spend",
                      value: "$page.free",
                      format: "rmShort",
                      tone: "spend",
                      parts: [
                        { label: "Already spent", value: "$page.spent", tone: "used" },
                        { label: "Remaining free to spend", value: "$page.stillFree", tone: "spend" },
                      ],
                      if: THIS,
                    },
                    { label: "To spend", value: "$page.free", format: "rmShort", tone: "spend", if: LATER },
                    { label: "Spent", value: "$page.spent", format: "rmShort", tone: "spend", if: PAST },
                    { label: "To save", value: "$page.savings", format: "rmShort", tone: "kept", of: "$page.keepAmount", overIf: "$page.savingsEaten", gone: "Taken from To save", if: { not: PAST } },
                    { label: "Kept", value: "$page.kept", format: "rmShort", tone: "kept", note: "Plan was {page.keepAmount|rmShort}", if: { all: [PAST, KEPT] } },
                    { label: "Overspent", value: "$page.kept", format: "rmShort", abs: true, tone: "kept", overIf: { not: KEPT }, bar: false, note: "Plan was {page.keepAmount|rmShort}", if: { all: [PAST, { not: KEPT }] } },
                  ],
                  fallback: {
                    b: "stack",
                    id: "old",
                    kids: [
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
                          { label: "Kept", value: "$page.kept", format: "rm", tone: "kept", detail: "Planned savings {page.keepAmount|rm}" },
                        ],
                      },
                    ],
                  },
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
 * Spending breakdown (revision 10, board rounds 76 and 77, spendCard): what the pay month on show was spent on, as a
 * ring with each category's row under it; "Nothing spent yet" with none. It moves with the pay month, as Salary
 * breakdown does, and was the ring under that card's rule until revision 9.
 */
export const SPENDING_BREAKDOWN = {
  type: "blocks" as const,
  version: 1,
  title: "Spending breakdown",
  config: {
    key: "spending_breakdown",
    collection: "expenses",
    summary: { figure: "$now.spent", format: "rmShort", caption: "spent this pay month" },
    values: { now: "money.today", page: "money.payMonth" },
    reads: {
      cats: { table: "expenses", kind: "series", aggregate: "sum", field: "amount", groupBy: { field: "category", bucket: "value" }, period: { by: "payMonth", offset: "page" } },
    },
    state: { pm: { type: "period", default: "current", shared: true } },
    pages: { by: "payMonth", state: "pm", from: "first", to: 6 },
    tree: {
      b: "card",
      id: "card",
      kids: [
        { b: "title", id: "title", text: "Spending breakdown" },
        {
          b: "pager",
          id: "months",
          swipe: false,
          kids: [{ b: "ring", id: "ring", series: "$read.cats", center: "Spent on", shades: "spend", empty: "Nothing spent yet" }],
        },
      ],
    },
  },
};

const myr = { currency: "MYR" };
const now = { defaultNow: true };

/**
 * Expenses' notification rules (docs/architecture/notifications.md): a commitment leaving today, a line on Home's apps
 * page; today's spending past today's limit, stored once a day; and the pay month's spending before today more than 10%
 * past the plan's pace (the engine's `overPlanShare`), stored once a pay month.
 */
export const EXPENSES_NOTIFY: NotifyConfig = {
  emoji: "💸",
  rules: [
    { id: "leaving", kind: "due", from: { engine: "commitments" }, when: "today", subject: "{item.what} {item.amount|rmShort}", detail: ["Leaves today"] },
    {
      id: "over_today",
      kind: "threshold",
      value: "$now.spentToday",
      over: "$now.limit",
      per: "day",
      subject: "Over today's limit",
      detail: ["{now.spentToday|rmShort} spent of {now.limit|rm}"],
      notice: { text: "You're {now.overBy|rmShort} over today's limit." },
    },
    {
      id: "over_plan",
      kind: "threshold",
      value: "$now.overPlanShare",
      over: 0.1,
      per: "payMonth",
      subject: "Over plan so far",
      detail: ["{now.overPlan|rm} more than planned by now"],
      notice: { text: "You're {now.overPlan|rm} over plan so far." },
    },
  ],
};

/**
 * Expenses on Home's apps page (`poc.html` appsGrid, TEMPLATES' card): what was spent today, with its sen (revision 11,
 * board round 84: "RM 9.50 spent today"), never under RM 0 should a row taken off outweigh the day, and the days to
 * payday, which the poster leaves out.
 */
export const EXPENSES_CARD: HomeCardConfig = {
  figure: "$now.spentToday",
  format: "rmShort",
  min: 0,
  caption: "spent today",
  pill: [{ text: "{now.daysAfterToday|days} to payday" }],
};

/** A spend's Note (round 44): what it was for, in the person's words; empty unless said. Never needed to save. */
const NOTE = {
  key: "notes",
  label: "Note",
  type: "text" as const,
  description: 'What the spend was for, beyond what it was, e.g. "Lunch with Wei at the office canteen"; empty when nothing more is said',
  options: {},
};

export const EXPENSES_V2: TemplateSpec = {
  specVersion: 2,
  // 2: prototype v55's pay month over four cards. 3: v69's sentence, two-sentence reasoning, To-do's calendar design and "Your numbers".
  // 4: the notification rules and Home's apps page's card (docs/architecture/notifications.md); the cards are 3's.
  // 5: v70's calendar day, its commitments one card over "Total commitments", and a row's preview before its form
  // (`data.view`).
  // 6: round 44's Note on a spend (`notes`): a few lines in its form, under its category in its preview.
  // 7: round 45's preview (name and price, the note, then category and date as badges) and Note before Category.
  // 8: v88's calendar (rounds 59 to 66): one title row with ‹ ›, "Heatmap | Activity", the plain grid with its date
  // marks, and the day picked in a sheet.
  // 9: board v93's pay month sentence (rounds 52 and 61 to 65): "This pay month [25 Oct – 24 Nov] you've spent
  // [RM 806]", "You're on track", no ordinals and no full stops; and no Today card (round 51: Home's poster says it).
  // An older build draws the same blocks.
  // 10: the Plan in ringgit (the founder's savings model): setup's "How much do you want to save?", Plan's Savings
  // column and "Planned savings" to change it; templates:upgrade gives each row from before its amount. And board v103
  // (rounds 75b to 79): Daily spending's last pay month bars, plan line, commitment dots and key, and its
  // figure underlined below plan; Calendar titled, its ⓘ opening the pay month's sheet, the heatmap's key in
  // percentages and the day sheet's empty days; Salary breakdown's bar and tree (`breakdown`, catalogue 6, with
  // revision 9's blocks as its fallback); Spending breakdown a card of its own; the pay month sheet's words.
  // 11: board v110 (rounds 81b to 84): Spending breakdown first and Daily spending last; Salary breakdown's Commitments,
  // To spend (Already spent and Remaining free to spend, `parts`) and To save, Spent in one colour; and Home's poster
  // says what was spent today. An older build draws To spend as one row.
  // 12: board v112 (round 87): the salary and money in shown until the eye hides them (`showIncome` defaults to shown).
  // Nothing else changes; an older build reads the same default.
  // 13: board v120 (round 93): the pay month named by the month it ends in ("This Nov pay month", "So far this Nov pay
  // month", from the page's `short`), and a calendar day's empty words ("No spending", `emptyDay`; "No commitments"). An
  // older build says "Nothing spent" for `emptyDay`.
  // 14: board v127 (rounds 94 to 97): a row's preview has one badge (a spend's category, money in's "Money in"), its
  // day in View info (`data.view`); commitments are "Due" on a day with its ordinal; Groceries and Personal care join
  // the categories (the field's options and description); Daily spending is a line up to today with the commitments
  // paid so far under it (`paid`; `last` and `commits` no longer drawn, still accepted); Your numbers has no "÷ days"
  // line (the app no longer draws `month.calc`; it stays, as older builds read it). An older build draws the badges it
  // knows and the bars without last month's.
  revision: 14,
  layout: {
    fixed: true,
    home: { entries: { table: "expenses", title: "item", value: [{ field: "amount" }], day: "date" }, card: EXPENSES_CARD },
  },
  notify: EXPENSES_NOTIFY,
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
          // Board v127 round 97 (founder: "add 2 more fields that are usually how people spend"): Groceries and Personal
          // care, in the board's CATS order. Each takes its own shade by its value (the phone's CATEGORY_SHADES).
          description: "Kind of spend: food and drink is Food, Grab or petrol Transport, things bought Shopping, going out Fun, the supermarket Groceries, toiletries Personal care, a doctor or pharmacy Health, else Other",
          options: { choices: [{ value: "food", label: "Food" }, { value: "transport", label: "Transport" }, { value: "shopping", label: "Shopping" }, { value: "fun", label: "Fun" }, { value: "groceries", label: "Groceries" }, { value: "personal_care", label: "Personal care" }, { value: "health", label: "Health" }, { value: "other", label: "Other" }] },
        },
        { key: "date", label: "Date", type: "date", description: "The day it was spent", options: now },
        NOTE,
      ],
      write: "open",
      data: {
        sort: [{ by: "date", dir: "desc" }, { by: "entry", dir: "desc" }],
        columns: [{ field: "item", label: "What" }, { field: "amount", label: "Amount (RM)" }, { field: "category" }, { field: "date" }],
        add: {
          title: "Add a spend",
          editTitle: "Edit spend",
          fields: [
            { field: "item", label: "What", placeholder: "Nasi lemak" },
            { field: "amount", max: 10000, placeholder: "0.00" },
            // Round 45: "Note is always above all the other categories".
            { field: "notes", label: "Note", placeholder: "What was it for?", max: NOTE_MAX, lines: 4 },
            { field: "category", default: "food" },
          ],
        },
        // `poc.html` entry-view (round 45): what and how much under Expenses' band, its note, then one badge, its category
        // (round 97, founder: "Expenses: the category of spending"); "View info" folds its day and when it was last edited.
        view: { title: "item", amount: "amount", rows: [{ field: "notes", label: "Note" }], badges: [{ field: "category" }], more: [{ logged: "date", label: "Day" }, { meta: "edited", label: "Last edited" }] },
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
        add: { title: "Additional income", editTitle: "Edit additional income", fields: [{ field: "source", label: "What", placeholder: "Bonus" }, { field: "amount", int: true, min: 1, max: 100000 }, { field: "date", default: "today", max: "today" }] },
        // One badge (round 97): money in has no category, so it says what it is, its table's name "Money in"; "View info"
        // folds its day (`poc.html` entry-view dayWordY: "Tue 10 Nov"), who added it and when.
        view: { title: "source", amount: "amount", rows: [], badges: [{ meta: "table", label: "Money in" }], more: [{ logged: "date", label: "Day" }, { meta: "added_by", label: "Added by" }, { meta: "edited", label: "Last edited" }] },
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
        columns: [{ field: "what" }, { field: "amount", label: "Amount (RM)" }, { computed: "on", label: "Due" }, { field: "from" }, { computed: "until", label: "Until" }],
        lockedAction: "change",
      },
    },
    // Revision 10 (the founder's savings model, board SCREENS.save): an amount saved each pay month, never a share. An
    // app from before keeps its `keep` column, stored and shown nowhere; templates:upgrade gives each row its amount.
    {
      key: "plan",
      label: "Plan",
      description: "How much to save each month, from a pay month on.",
      fields: [
        { key: "from", label: "From", type: "date", description: "The pay month it starts in", options: now },
        { key: "save", label: "Savings", type: "currency", description: "How much is saved each month, in ringgit", options: myr },
      ],
      write: "locked",
      data: { sort: [{ by: "from", dir: "desc" }], columns: [{ computed: "shown_from", label: "From" }, { computed: "until", label: "Until" }, { field: "save", label: "Savings (RM)" }], lockedAction: "change" },
    },
  ],
  engine: {
    kind: "pay_month_money",
    tables: { spending: "expenses", moneyIn: "income", commitments: "commitments", plan: "plan" },
    period: { naming: "ends_in" },
    repeats: [{ name: "Salary", amount: "$answers.salary", day: "$answers.payday", startsPayMonth: true }],
  },
  setup: {
    values: {
      left: { op: "sub", a: "$answers.salary", b: "$answers.commitments.sum" },
      toSpend: { op: "sub", a: "$values.left", b: "$answers.save" },
    },
    checks: [
      { value: "$values.left", op: "gt", than: 0, step: "commits", message: "Your commitments come to more than your salary." },
      { value: "$values.toSpend", op: "gte", than: 0, step: "save", message: "More than what's left after commitments." },
    ],
    writes: [
      { table: "commitments", rows: "$answers.commitments", with: { from: "$engine.firstStart" } },
      { table: "plan", row: { from: "$engine.firstStart", save: "$answers.save" } },
    ],
    steps: [
      { id: "salary", kind: "money", answer: "salary", title: "What's your salary?", sub: "What lands in your account each month.", hint: "After EPF and tax.", min: 500, max: 100000, currency: { answer: "currency", choices: [...CURRENCY_CODES], default: DEFAULT_CURRENCY } },
      { id: "payday", kind: "dayWheel", answer: "payday", title: "When does it come in?" },
      {
        id: "commits",
        kind: "list",
        answer: "commitments",
        title: "Your monthly commitments",
        sub: "Recurring costs you pay every month, like rent, loans, family and instalments.",
        columns: ["what", "amount", "day", "until"],
        hint: "Give it a name, like Insurance.",
        // Board v127 `.ctally`: Salary − Commitments = Balance, read across over Next.
        tally: { from: "$answers.salary", firstLabel: "Salary", label: "Balance", shortLabel: "Short by" },
        change: { tallyFrom: "$money.next.in", firstLabel: "Money in", allowShort: true },
      },
      // Board SCREENS.save: ready amounts of about a tenth, a quarter, two fifths and three fifths of what's left.
      { id: "save", kind: "save", answer: "save", title: "How much do you want to save?", sub: "Each month, from the {values.left|rm} left after commitments.", left: "$values.left", shares: [0.1, 0.25, 0.4, 0.6] },
      // "Your numbers" (`poc.html` v69 SCREENS.summary): each month's salary as one bar, this pay month in words, the rate.
      {
        id: "ready",
        kind: "summary",
        title: "Your numbers",
        lead: "Your daily rate",
        figure: "$money.perDay",
        unit: "a day",
        cta: "Start",
        bar: { title: "Each month", over: "Salary {answers.salary|rm}" },
        rows: [
          { label: "Commitments", value: "$money.commitments", tone: "commit" },
          { label: "Savings", value: "$money.keepAmount", tone: "save" },
          { label: "Spending", value: "$money.free", tone: "spend" },
        ],
        // Round 95 (board v127 SCREENS.summary): the month's days and dates, no "÷ days" sum under them. `calc` stays for
        // builds before board v127, which draw it unconditionally; a build from v127 on doesn't draw it.
        month: { say: "This {money.month} has **{money.days|days}**.", sub: "{money.from|ordinalShort} – {money.to|ordinalShort}", calc: "{money.free|rm} to spend ÷ {money.days|days}" },
      },
    ],
  },
  change: {
    rows: [
      { title: "Extra money, just once", sub: "A side job, a bonus", opens: "addMoney" },
      { title: "Money every month", sub: "{money.sourcesLine}", opens: "sources" },
      { title: "My commitments", sub: "{now.commitments|rm} a month", path: ["commits", "when"] },
      { title: "Planned savings", sub: "{now.keepAmount|rm} a month", path: ["save", "when"] },
    ],
  },
  // Board round 51: no Today card. Round 81b (the founder: "Put spending breakdown as first component"): Spending
  // breakdown first, Daily spending last.
  components: [
    PAY_MONTH,
    SPENDING_BREAKDOWN,
    CALENDAR,
    SALARY_BREAKDOWN,
    DAILY_SPENDING,
    { type: "form", version: 1, title: "Add a spend", config: { collection: "expenses", submitLabel: "Add spend" } },
    { type: "form", version: 1, title: "Add additional income", config: { collection: "income", submitLabel: "Add additional income" } },
  ],
};

/**
 * "Later" on the phone's "Set up Expenses" popup (round 93, the founder's 6 Dec: "Later -> default values for
 * expenses"): the answers Expenses is set up with at once, through the same setup route its steps end with, so it is a
 * real Expenses that passed the same checks. A salary of 3,000 in the setup's default currency (none is sent), paid on
 * the 25th, no commitments, nothing saved; the person changes them in its Settings.
 */
export const EXPENSES_LATER = { salary: 3000, payday: 25, commitments: [], save: 0 } as const;

/**
 * The commitments Expenses' setup starts from (board v127 draftFor, round 95, the founder: "pre-default to Car loan and
 * Rent only"): two rows to change, delete or add to. The sample month (Aina's) keeps its own six.
 */
export const EXPENSES_START_COMMITMENTS = [
  { what: "Rent", amount: 750, day: 1 },
  { what: "Car loan", amount: 550, day: 5 },
] as const;

/** Expenses' template slug: the older "personal-finance", which the gallery, `lookOf` and apps' template link use. */
export const EXPENSES_SLUG = "personal-finance";

/** The template page's words (`poc.html` SCREENS.template). */
export const AINA_STORY = "Aina earns **RM 3,300** a month. **RM 2,030** of it goes to rent, her Myvi loan, PTPTN and her mum. She sees what is left to spend each day until her next payday.";
export const AINA_EXAMPLES = ["Nasi lemak 8.50", "Grab to the office, 14", "Got 300 for tutoring last month"];
