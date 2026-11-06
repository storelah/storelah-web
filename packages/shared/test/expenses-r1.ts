// Expenses' three cards as revision 1 of the template had them (packages/shared/src/templates/expenses.ts before
// revision 2), frozen: an app set up from revision 1 holds these in its components until it is upgraded, so the checks
// and the phone's blocks must still take them.

/** The tap details on Salary breakdown. */
const COMMIT_TIP = "Leaves every month on its own date, like rent.";
const SPENT_TIP = "What you pay for day to day, on top of commitments.";

/** Daily spending: what is left today, its reasoning, and a pager of the days spent since payday. */
export const DAILY_SPENDING = {
  type: "blocks" as const,
  version: 1,
  title: "Daily spending",
  config: {
    key: "daily_spending",
    collection: "expenses",
    home: { order: 1 },
    summary: {
      figure: "$now.left",
      format: "rmShort",
      caption: "left today",
      overIf: "$now.over",
      overCaption: "over today",
    },
    values: { now: "money.today", page: "money.payMonth" },
    state: {
      why: { type: "bool", default: false },
      dayPm: { type: "period", default: "current", shared: true },
      dayPick: { type: "date", default: null, shared: true },
    },
    pages: {
      by: "payMonth",
      state: "dayPm",
      from: "first",
      to: "current",
      onSwipe: [{ do: "set", state: "dayPick", to: null }],
    },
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
                {
                  if: { all: [{ not: "$now.firstMonth" }, "$now.hasSpentToday"] },
                  text: "You've spent **{now.spentBefore|rmShort}** before today.",
                },
                {
                  if: { all: [{ not: "$now.firstMonth" }, { not: "$now.hasSpentToday" }] },
                  text: "You've spent **{now.spentBefore|rmShort}** so far.",
                },
                {
                  if: { all: [{ not: "$now.firstMonth" }, "$now.pastIt"] },
                  text: "That's past it, so nothing is left until payday.",
                },
                {
                  if: { all: [{ not: "$now.firstMonth" }, "$now.cutDown"] },
                  text: "Cut down to **{now.limit|rmShort}** a day to stay on track.",
                },
                {
                  if: { all: [{ not: "$now.firstMonth" }, "$now.onTrack"] },
                  text: "You can spend **{now.limit|rmShort}** a day and stay on track.",
                },
                {
                  if: { all: ["$now.hasSpentToday", "$now.over"] },
                  text: "Today's **{now.spentToday|rmShort}** puts you **{now.overBy|rmShort}** over.",
                },
                {
                  if: { all: ["$now.hasSpentToday", { not: "$now.over" }] },
                  text: "Today's **{now.spentToday|rmShort}** leaves **{now.left|rmShort}**.",
                },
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
              tips: {
                today: "today",
                empty: "Nothing yet",
                later: "Still to come",
                line: "Recommended a day\n{page.free|rm} to spend ÷ {page.length} days",
              },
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
    summary: { figure: "$now.spent", format: "rmShort", caption: "spent this pay month" },
    values: { now: "money.today", page: "money.payMonth" },
    state: {
      calPm: { type: "period", default: "current" },
      calDay: { type: "date", default: null },
      showIncome: { type: "bool", default: false, shared: true },
      dayPm: { type: "period", default: "current", shared: true },
      dayPick: { type: "date", default: null, shared: true },
    },
    pages: {
      by: "payMonth",
      state: "calPm",
      from: "first",
      to: 6,
      onSwipe: [{ do: "set", state: "calDay", to: null }],
    },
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
                {
                  b: "monthHeader",
                  id: "head",
                  text: "{page.name} {page.year}",
                  arrows: true,
                  pill: {
                    text: "{page.from|dayMonth} – {page.to|dayMonth}",
                    tap: [{ do: "openSheet", sheet: "moveStart", pm: "$page.key" }],
                  },
                },
                { b: "note", id: "moved", text: "{page.movedNote}", if: "$page.movedFrom" },
                { b: "payCalendar", id: "grid", days: "$page.days", pick: "calDay", marks: true },
                {
                  b: "keyRows",
                  id: "key",
                  if: { not: "$state.calDay" },
                  rows: [
                    {
                      label: "Money in",
                      value: "$page.moneyInShown",
                      format: "rmShort",
                      tone: "in",
                      sign: "plus",
                      hiddenUnless: "showIncome",
                    },
                    {
                      label: "Commitments",
                      value: "$page.commitments",
                      format: "rmShort",
                      tone: "commit",
                      sign: "minus",
                      detail: COMMIT_TIP,
                    },
                    {
                      label: "Spent",
                      value: "$page.spent",
                      format: "rmShort",
                      tone: "spend",
                      sign: "minus",
                      detail: SPENT_TIP,
                      if: "$page.spent",
                    },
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
                {
                  b: "limitBar",
                  id: "limit",
                  days: "$page.days",
                  pick: "calDay",
                  label: "Daily limit",
                  tip: "What was left that morning ÷ days to payday",
                },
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
      cats: {
        table: "expenses",
        kind: "series",
        aggregate: "sum",
        field: "amount",
        groupBy: { field: "category", bucket: "value" },
        period: { by: "payMonth", offset: "page" },
      },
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
                    {
                      label: "Commitments",
                      value: "$page.commitments",
                      format: "rmShort",
                      tone: "commit",
                      detail: COMMIT_TIP,
                    },
                    { label: "Spent", value: "$page.spent", format: "rmShort", tone: "spend", detail: SPENT_TIP },
                    {
                      label: "Kept",
                      value: "$page.kept",
                      format: "rm",
                      tone: "kept",
                      detail: "Aim: keep at least {page.keepAmount|rm} ({page.keepPct}%) by payday",
                      if: { value: "$page.key", op: "eq", than: "$now.key" },
                    },
                    {
                      label: "Kept",
                      value: "$page.kept",
                      format: "rm",
                      tone: "kept",
                      detail: "Aim: keep at least {page.keepAmount|rm} ({page.keepPct}%)",
                      if: { value: "$page.key", op: "neq", than: "$now.key" },
                    },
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
