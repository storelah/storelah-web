// To-do's two cards as revision 1 of the template had them (packages/shared/src/templates/todo.ts before revision 2,
// prototype v57/v58), frozen: an app adopted from revision 1 holds these in its components until it is upgraded, so the
// checks and the phone's blocks must still take them.

/** On a day only with a date: an undated to-do's date falls back to when it was added, so every read asks for one. */
const DATED = { field: "date", op: "not_empty" };
/** Still to do: done is anything but yes, so one never ticked counts. */
const OPEN = { field: "done", op: "neq", value: true };

type Unit = "week" | "month";
/** A list's to-dos by day, over the page on show: timed ones first and soonest first, as the prototype orders them (tdByWhen). */
const dayRead = (table: string, preset: Unit) => ({ table, kind: "days", period: { by: "calendar", preset, offset: "page" }, filters: [DATED], sort: { field: "time", direction: "asc" } });
/** How many of a list's to-dos are still to do this week or month: what the summary counts. */
const leftRead = (table: string, preset: Unit) => ({ table, kind: "value", aggregate: "count", period: { by: "calendar", preset }, filters: [DATED, OPEN] });
const reads = (preset: Unit) => ({ work: dayRead("work", preset), personal: dayRead("personal", preset), workLeft: leftRead("work", preset), personalLeft: leftRead("personal", preset) });
/** Both lists' to-dos still to do: an older build's whole card, and the web's. */
const summary = (caption: string) => ({ figure: { op: "add", a: "$read.workLeft", b: "$read.personalLeft" }, format: "number", caption });

/** Work, then Personal, each by its tone; a Work to-do's type shows under its title. */
const LISTS = [
  { label: "Work", days: "$read.work", tone: "list1", subField: "type" },
  { label: "Personal", days: "$read.personal", tone: "list2" },
];
/** A day's to-dos: a tap edits one, its tick marks it done. */
const DAY_ROWS = {
  titleField: "what",
  timeField: "time",
  tap: [{ do: "openRow", row: "$item.id" }],
  tick: [{ do: "toggleDone", row: "$item.id" }],
  more: "and {item.more} more in Data",
};

/**
 * The week (`poc.html` tdWeekCard): its month and which week it is, with ‹ ›; its seven days as tiles, each with how
 * many of each list are still to do; and the day picked, today by default, folding open under them. Two weeks back to
 * four ahead, by the arrows only: its pager takes no swipe, so a swipe on it moves Home to the next app, and still
 * glides to the week the arrows step to (`poc.html` v58 tdWeekGo). First on Home.
 */
export const WEEK_CARD = {
  type: "blocks" as const,
  version: 1,
  title: "Week",
  config: {
    key: "week",
    collection: "work",
    home: { order: 1 },
    doneField: "done",
    summary: summary("to do this week"),
    reads: reads("week"),
    state: {
      wk: { type: "period", default: "current" },
      day: { type: "date", default: null },
      dayOpen: { type: "bool", default: true },
    },
    // Another week picks nothing, and back on this one today is picked again, open.
    pages: { by: "week", state: "wk", from: -2, to: 4, onSwipe: [{ do: "set", state: "day", to: null }, { do: "set", state: "dayOpen", to: true }] },
    tree: {
      b: "card",
      id: "card",
      kids: [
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
                { b: "monthHeader", id: "head", text: "{page.title}", sub: "{page.range}", size: "page", arrows: true },
                { b: "weekTiles", id: "tiles", lists: LISTS, pick: "day", show: "dayOpen", today: "Today", free: "Free", allDone: "All done" },
                { b: "dayList", id: "day", lists: LISTS, pick: "day", show: "dayOpen", today: "Today", empty: "Nothing planned", ...DAY_ROWS },
              ],
            },
          ],
        },
      ],
    },
  },
};

/**
 * The month (`poc.html` tdMonthCard), as Expenses' calendar: each date with a badge per list of how many are still to
 * do; a date picked opens its lists under the grid, each list into its to-dos. The month before to two ahead.
 */
export const MONTH_CARD = {
  type: "blocks" as const,
  version: 1,
  title: "Calendar",
  config: {
    key: "month",
    collection: "work",
    doneField: "done",
    summary: summary("to do this month"),
    reads: reads("month"),
    state: {
      mo: { type: "period", default: "current" },
      calDay: { type: "date", default: null },
    },
    // Leaving a month closes the day picked on it.
    pages: { by: "month", state: "mo", from: -1, to: 2, onSwipe: [{ do: "set", state: "calDay", to: null }] },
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
                  key: [
                    { label: "Work", tone: "list1" },
                    { label: "Personal", tone: "list2" },
                  ],
                  arrows: true,
                },
                { b: "monthGrid", id: "grid", lists: LISTS, pick: "calDay" },
                {
                  b: "listCards",
                  id: "day",
                  lists: LISTS,
                  pick: "calDay",
                  head: "**{item.date|ordinalMonth}** to-dos",
                  empty: "Nothing planned",
                  left: "to do",
                  allDone: "All done",
                  ...DAY_ROWS,
                },
              ],
            },
          ],
        },
      ],
    },
  },
};
