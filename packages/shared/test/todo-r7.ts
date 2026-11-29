/**
 * Revision 7's week and month cards, as the To-do template had them before v88's calendars (revision 8): the week's month
 * large over "This week", the month's date large with its lists' key, a badge per list, the day's lists inline. Apps not
 * yet upgraded keep them, and the phone still draws them (apps/mobile __tests__/renderer/tree/todo.test.tsx).
 */
export const WEEK_CARD = {
  type: "blocks" as const,
  version: 1,
  title: "Week",
  config: {
    key: "week",
    collection: "work",
    home: {
      order: 1,
    },
    doneField: "done",
    summary: {
      figure: {
        op: "add",
        a: "$read.workLeft",
        b: "$read.personalLeft",
      },
      format: "number",
      caption: "to do this week",
    },
    reads: {
      work: {
        table: "work",
        kind: "days",
        period: {
          by: "calendar",
          preset: "week",
          offset: "page",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
        ],
        sort: {
          field: "time",
          direction: "asc",
        },
      },
      personal: {
        table: "personal",
        kind: "days",
        period: {
          by: "calendar",
          preset: "week",
          offset: "page",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
        ],
        sort: {
          field: "time",
          direction: "asc",
        },
      },
      workLeft: {
        table: "work",
        kind: "value",
        aggregate: "count",
        period: {
          by: "calendar",
          preset: "week",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
      },
      personalLeft: {
        table: "personal",
        kind: "value",
        aggregate: "count",
        period: {
          by: "calendar",
          preset: "week",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
      },
      overWork: {
        table: "work",
        kind: "rows",
        period: {
          by: "calendar",
          preset: "today",
          offset: -1,
          upTo: true,
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
        sort: {
          field: "date",
          direction: "asc",
          then: "time",
        },
        limit: 24,
      },
      overPersonal: {
        table: "personal",
        kind: "rows",
        period: {
          by: "calendar",
          preset: "today",
          offset: -1,
          upTo: true,
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
        sort: {
          field: "date",
          direction: "asc",
          then: "time",
        },
        limit: 24,
      },
      todayWork: {
        table: "work",
        kind: "rows",
        period: {
          by: "calendar",
          preset: "today",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
        sort: {
          field: "date",
          direction: "asc",
          then: "time",
        },
        limit: 24,
      },
      todayPersonal: {
        table: "personal",
        kind: "rows",
        period: {
          by: "calendar",
          preset: "today",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
        sort: {
          field: "date",
          direction: "asc",
          then: "time",
        },
        limit: 24,
      },
      tomorrowWork: {
        table: "work",
        kind: "rows",
        period: {
          by: "calendar",
          preset: "today",
          offset: 1,
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
        sort: {
          field: "date",
          direction: "asc",
          then: "time",
        },
        limit: 24,
      },
      tomorrowPersonal: {
        table: "personal",
        kind: "rows",
        period: {
          by: "calendar",
          preset: "today",
          offset: 1,
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
        sort: {
          field: "date",
          direction: "asc",
          then: "time",
        },
        limit: 24,
      },
      weekWork: {
        table: "work",
        kind: "rows",
        period: {
          by: "calendar",
          preset: "week",
          fromToday: 2,
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
        sort: {
          field: "date",
          direction: "asc",
          then: "time",
        },
        limit: 24,
      },
      weekPersonal: {
        table: "personal",
        kind: "rows",
        period: {
          by: "calendar",
          preset: "week",
          fromToday: 2,
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
        sort: {
          field: "date",
          direction: "asc",
          then: "time",
        },
        limit: 24,
      },
      aheadWork: {
        table: "work",
        kind: "value",
        aggregate: "count",
        period: {
          by: "calendar",
          preset: "today",
          onward: true,
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
      },
      aheadPersonal: {
        table: "personal",
        kind: "value",
        aggregate: "count",
        period: {
          by: "calendar",
          preset: "today",
          onward: true,
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
      },
    },
    state: {
      wk: {
        type: "period",
        default: "current",
      },
      day: {
        type: "date",
        default: null,
      },
      dayOpen: {
        type: "bool",
        default: false,
      },
      set: {
        type: "text",
        default: null,
      },
      group: {
        type: "bool",
        default: false,
      },
    },
    pages: {
      by: "week",
      state: "wk",
      from: -2,
      to: 4,
      onSwipe: [
        {
          do: "set",
          state: "day",
          to: null,
        },
        {
          do: "set",
          state: "dayOpen",
          to: false,
        },
      ],
    },
    tree: {
      b: "stack",
      id: "page",
      kids: [
        {
          b: "dueSentence",
          id: "summary",
          optional: true,
          sets: [
            {
              key: "overdue",
              label: "Overdue",
              word: "overdue",
              tone: "over",
              empty: "Nothing overdue",
              lists: [
                {
                  label: "Work",
                  rows: "$read.overWork",
                  tone: "list1",
                  subField: "type",
                },
                {
                  label: "Personal",
                  rows: "$read.overPersonal",
                  tone: "list2",
                },
              ],
            },
            {
              key: "today",
              label: "Today",
              word: "due today",
              tone: "accent",
              empty: "Nothing today",
              soon: true,
              oneDay: true,
              noun: false,
              none: "none",
              lists: [
                {
                  label: "Work",
                  rows: "$read.todayWork",
                  tone: "list1",
                  subField: "type",
                },
                {
                  label: "Personal",
                  rows: "$read.todayPersonal",
                  tone: "list2",
                },
              ],
            },
            {
              key: "tomorrow",
              label: "Tomorrow",
              word: "due tomorrow",
              tone: "accent",
              empty: "Nothing tomorrow",
              soon: true,
              oneDay: true,
              noun: false,
              none: "none",
              lists: [
                {
                  label: "Work",
                  rows: "$read.tomorrowWork",
                  tone: "list1",
                  subField: "type",
                },
                {
                  label: "Personal",
                  rows: "$read.tomorrowPersonal",
                  tone: "list2",
                },
              ],
            },
            {
              key: "week",
              label: "This week",
              word: "more this week",
              tone: "accent",
              empty: "Nothing this week",
              soon: true,
              noun: false,
              lists: [
                {
                  label: "Work",
                  rows: "$read.weekWork",
                  tone: "list1",
                  subField: "type",
                },
                {
                  label: "Personal",
                  rows: "$read.weekPersonal",
                  tone: "list2",
                },
              ],
            },
          ],
          set: "set",
          lead: "You have",
          and: "and",
          item: "item",
          items: "items",
          none: "no",
          stop: ".",
          empty: "Start by creating your first to-do",
          clear: "Nothing coming up",
          hint: "Speak into the app",
          caughtUp: "You're all caught up this week.",
          ahead: ["$read.aheadWork", "$read.aheadPersonal"],
        },
        {
          b: "pager",
          id: "weeks",
          swipe: false,
          glide: true,
          kids: [
            {
              b: "stack",
              id: "week",
              kids: [
                {
                  b: "monthHeader",
                  id: "head",
                  text: "{page.title}",
                  sub: "{page.range}",
                  size: "page",
                  arrows: true,
                  today: "Today",
                },
                {
                  b: "weekTiles",
                  id: "tiles",
                  lists: [
                    {
                      label: "Work",
                      days: "$read.work",
                      tone: "list1",
                      subField: "type",
                    },
                    {
                      label: "Personal",
                      days: "$read.personal",
                      tone: "list2",
                    },
                  ],
                  pick: "day",
                  show: "dayOpen",
                  set: "set",
                  today: "Today",
                  free: "Free",
                  allDone: "All done",
                },
                {
                  b: "dayList",
                  id: "day",
                  lists: [
                    {
                      label: "Work",
                      days: "$read.work",
                      tone: "list1",
                      subField: "type",
                    },
                    {
                      label: "Personal",
                      days: "$read.personal",
                      tone: "list2",
                    },
                  ],
                  pick: "day",
                  show: "dayOpen",
                  today: "Today",
                  empty: "Nothing planned",
                  titleField: "what",
                  timeField: "time",
                  tap: [
                    {
                      do: "openRow",
                      row: "$item.id",
                    },
                  ],
                  tick: [
                    {
                      do: "toggleDone",
                      row: "$item.id",
                    },
                  ],
                  more: "and {item.more} more in Data",
                  set: "set",
                  sets: [
                    {
                      key: "overdue",
                      label: "Overdue",
                      word: "overdue",
                      tone: "over",
                      empty: "Nothing overdue",
                      lists: [
                        {
                          label: "Work",
                          rows: "$read.overWork",
                          tone: "list1",
                          subField: "type",
                        },
                        {
                          label: "Personal",
                          rows: "$read.overPersonal",
                          tone: "list2",
                        },
                      ],
                    },
                    {
                      key: "today",
                      label: "Today",
                      word: "due today",
                      tone: "accent",
                      empty: "Nothing today",
                      soon: true,
                      oneDay: true,
                      noun: false,
                      none: "none",
                      lists: [
                        {
                          label: "Work",
                          rows: "$read.todayWork",
                          tone: "list1",
                          subField: "type",
                        },
                        {
                          label: "Personal",
                          rows: "$read.todayPersonal",
                          tone: "list2",
                        },
                      ],
                    },
                    {
                      key: "tomorrow",
                      label: "Tomorrow",
                      word: "due tomorrow",
                      tone: "accent",
                      empty: "Nothing tomorrow",
                      soon: true,
                      oneDay: true,
                      noun: false,
                      none: "none",
                      lists: [
                        {
                          label: "Work",
                          rows: "$read.tomorrowWork",
                          tone: "list1",
                          subField: "type",
                        },
                        {
                          label: "Personal",
                          rows: "$read.tomorrowPersonal",
                          tone: "list2",
                        },
                      ],
                    },
                    {
                      key: "week",
                      label: "This week",
                      word: "more this week",
                      tone: "accent",
                      empty: "Nothing this week",
                      soon: true,
                      noun: false,
                      lists: [
                        {
                          label: "Work",
                          rows: "$read.weekWork",
                          tone: "list1",
                          subField: "type",
                        },
                        {
                          label: "Personal",
                          rows: "$read.weekPersonal",
                          tone: "list2",
                        },
                      ],
                    },
                  ],
                  tomorrow: "Tomorrow",
                  one: "to-do",
                  many: "to-dos",
                  allDone: "All done",
                  group: {
                    state: "group",
                    label: "Group by list",
                    other: "Other",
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

export const MONTH_CARD = {
  type: "blocks" as const,
  version: 1,
  title: "Calendar",
  config: {
    key: "month",
    collection: "work",
    doneField: "done",
    summary: {
      figure: {
        op: "add",
        a: "$read.workLeft",
        b: "$read.personalLeft",
      },
      format: "number",
      caption: "to do this month",
    },
    reads: {
      work: {
        table: "work",
        kind: "days",
        period: {
          by: "calendar",
          preset: "month",
          offset: "page",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
        ],
        sort: {
          field: "time",
          direction: "asc",
        },
      },
      personal: {
        table: "personal",
        kind: "days",
        period: {
          by: "calendar",
          preset: "month",
          offset: "page",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
        ],
        sort: {
          field: "time",
          direction: "asc",
        },
      },
      workLeft: {
        table: "work",
        kind: "value",
        aggregate: "count",
        period: {
          by: "calendar",
          preset: "month",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
      },
      personalLeft: {
        table: "personal",
        kind: "value",
        aggregate: "count",
        period: {
          by: "calendar",
          preset: "month",
        },
        filters: [
          {
            field: "date",
            op: "not_empty",
          },
          {
            field: "done",
            op: "neq",
            value: true,
          },
        ],
      },
    },
    state: {
      mo: {
        type: "period",
        default: "current",
      },
      calDay: {
        type: "date",
        default: null,
      },
    },
    pages: {
      by: "month",
      state: "mo",
      from: -1,
      to: 2,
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
                  text: "{page.title}",
                  size: "day",
                  pick: "calDay",
                  key: [
                    {
                      label: "Work",
                      tone: "list1",
                    },
                    {
                      label: "Personal",
                      tone: "list2",
                    },
                  ],
                  arrows: true,
                },
                {
                  b: "monthGrid",
                  id: "grid",
                  lists: [
                    {
                      label: "Work",
                      days: "$read.work",
                      tone: "list1",
                      subField: "type",
                    },
                    {
                      label: "Personal",
                      days: "$read.personal",
                      tone: "list2",
                    },
                  ],
                  pick: "calDay",
                  key: true,
                },
                {
                  b: "listCards",
                  id: "day",
                  lists: [
                    {
                      label: "Work",
                      days: "$read.work",
                      tone: "list1",
                      subField: "type",
                    },
                    {
                      label: "Personal",
                      days: "$read.personal",
                      tone: "list2",
                    },
                  ],
                  pick: "calDay",
                  head: "**{item.date|ordinalMonth}** to-dos",
                  empty: "Nothing planned",
                  left: "to do",
                  allDone: "All done",
                  titleField: "what",
                  timeField: "time",
                  tap: [
                    {
                      do: "openRow",
                      row: "$item.id",
                    },
                  ],
                  tick: [
                    {
                      do: "toggleDone",
                      row: "$item.id",
                    },
                  ],
                  more: "and {item.more} more in Data",
                },
              ],
            },
          ],
        },
      ],
    },
  },
};
