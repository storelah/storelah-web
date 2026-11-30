/**
 * Revision 7's Calendar card, as the Expenses template had it before v88's calendars (revision 8): the date picked large,
 * the tinted weekday bar, the signs and their key, the day's cards inline. Apps not yet upgraded keep it, and the phone
 * still draws it (apps/mobile __tests__/renderer/tree/calendar.test.tsx).
 */
export const CALENDAR = {
  type: "blocks" as const,
  version: 1,
  title: "Calendar",
  config: {
    key: "calendar",
    collection: "expenses",
    summary: {
      figure: "$now.spent",
      format: "rmShort",
      caption: "spent this pay month",
    },
    values: {
      now: "money.today",
      page: "money.payMonth",
    },
    reads: {
      bought: {
        table: "expenses",
        kind: "days",
        period: {
          by: "payMonth",
          offset: "page",
        },
        sort: {
          field: "date",
          direction: "asc",
        },
      },
    },
    state: {
      pm: {
        type: "period",
        default: "current",
        shared: true,
      },
      calDay: {
        type: "date",
        default: null,
        shared: true,
      },
      showIncome: {
        type: "bool",
        default: false,
        shared: true,
      },
    },
    pages: {
      by: "payMonth",
      state: "pm",
      from: "first",
      to: 6,
      onSwipe: [
        {
          do: "set",
          state: "calDay",
          to: null,
        },
      ],
    },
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
                {
                  b: "monthHeader",
                  id: "head",
                  text: "{page.name}",
                  size: "cycle",
                  pick: "calDay",
                  arrows: true,
                },
                {
                  b: "note",
                  id: "moved",
                  text: "{page.movedNote}",
                  if: "$page.movedFrom",
                },
                {
                  b: "payCalendar",
                  id: "grid",
                  days: "$page.days",
                  pick: "calDay",
                  marks: true,
                  weekdays: "bar",
                  key: [
                    {
                      label: "Money in",
                      tone: "in",
                      sign: "plus",
                    },
                    {
                      label: "Commitments",
                      tone: "commit",
                      sign: "minus",
                    },
                    {
                      label: "Spent",
                      tone: "spend",
                      sign: "minus",
                    },
                  ],
                },
                {
                  b: "note",
                  id: "ended",
                  lines: "$page.ended",
                  if: {
                    not: "$state.calDay",
                  },
                },
                {
                  b: "dayCards",
                  id: "day",
                  days: "$page.days",
                  pick: "calDay",
                  head: "**{item.date|ordinalMonth}**",
                  empty: "Nothing spent",
                  spentLabel: "Spent",
                  spentRows: {
                    rows: "$read.bought",
                    titleField: "item",
                    subField: "category",
                    valueField: "amount",
                    tap: [
                      {
                        do: "openRow",
                        row: "$item.id",
                      },
                    ],
                  },
                  total: "Total spent",
                  commitTotal: "Total commitments",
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
