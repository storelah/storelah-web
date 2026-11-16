// To-do's week card as revisions 3 and 4 of the template had it (packages/shared/src/templates/todo.ts before revision
// 5, prototype v69), frozen: an app adopted from them holds it in its components until it is upgraded, so the checks and
// the phone's blocks must still take it. Revision 5 left the month card as it was.
/**
 * On a day only with a date: an undated to-do's date falls back to when it was added, so every read asks for one. A
 * to-do said with no day is today's (the date field's `defaultNow`); one is undated only when the drawer's "No date"
 * leaves it so.
 */
const DATED = { field: "date", op: "not_empty" };
/** Still to do: done is anything but yes, so one never ticked counts. */
const OPEN = { field: "done", op: "neq", value: true };

type Unit = "week" | "month";
/** A list's to-dos by day, over the page on show: timed ones first and soonest first, as the prototype orders them (tdByWhen). */
const dayRead = (table: string, preset: Unit) => ({ table, kind: "days", period: { by: "calendar", preset, offset: "page" }, filters: [DATED], sort: { field: "time", direction: "asc" } });
/** How many of a list's to-dos are still to do this week or month: what the summary counts. */
const leftRead = (table: string, preset: Unit) => ({ table, kind: "value", aggregate: "count", period: { by: "calendar", preset }, filters: [DATED, OPEN] });
const reads = (preset: Unit) => ({ work: dayRead("work", preset), personal: dayRead("personal", preset), workLeft: leftRead("work", preset), personalLeft: leftRead("personal", preset) });
/**
 * The summary's sets (`poc.html` v69 tdInSet), each over its days: dated before today (overdue), today, tomorrow, and
 * the rest of this week after tomorrow (none of it from Saturday on). An undated to-do is in none.
 */
const SET_DAYS = {
  over: { by: "calendar", preset: "today", offset: -1, upTo: true },
  today: { by: "calendar", preset: "today" },
  tomorrow: { by: "calendar", preset: "today", offset: 1 },
  week: { by: "calendar", preset: "week", fromToday: 2 },
} as const;
type When = keyof typeof SET_DAYS;
/** A list's to-dos still to do in a set: the 24 soonest, by day then time, and how many there are. Home's summary reads them too. */
const setRead = (table: string, when: When) => ({ table, kind: "rows", period: SET_DAYS[when], filters: [DATED, OPEN], sort: { field: "date", direction: "asc", then: "time" }, limit: 24 });
/** How many of a list's to-dos are still to do from today on, with no end: what tells "caught up this week" from "nothing coming up". */
const aheadRead = (table: string) => ({ table, kind: "value", aggregate: "count", period: { by: "calendar", preset: "today", onward: true }, filters: [DATED, OPEN] });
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

/** A set's lists: Work's and Personal's rows read for it (`$read.todayWork`), a Work to-do's type under its title. */
const setLists = (when: When) => [
  { label: "Work", rows: `$read.${when}Work`, tone: "list1", subField: "type" },
  { label: "Personal", rows: `$read.${when}Personal`, tone: "list2" },
];

/**
 * The summary's sets (`poc.html` v69 tdSummary, tdSetList): what's overdue, in red, then today's, tomorrow's and the
 * rest of this week's, in the app's colour, each across both lists. The summary says what's overdue and the first of
 * the others with any left ("4 due today"); the week's fold shows the one picked, a single day's with no day over it.
 */
const SETS = [
  { key: "overdue", label: "Overdue", word: "overdue", tone: "over", empty: "Nothing overdue", lists: setLists("over") },
  { key: "today", label: "Today", word: "due today", tone: "accent", empty: "Nothing today", soon: true, oneDay: true, noun: false, none: "none", lists: setLists("today") },
  { key: "tomorrow", label: "Tomorrow", word: "due tomorrow", tone: "accent", empty: "Nothing tomorrow", soon: true, oneDay: true, noun: false, none: "none", lists: setLists("tomorrow") },
  { key: "week", label: "This week", word: "more this week", tone: "accent", empty: "Nothing this week", soon: true, noun: false, lists: setLists("week") },
];

/**
 * The week (`poc.html` v69 tdSummary, tdWeekCard), first on Home and on the app page. Over the card, on both: "You have 1
 * overdue item and 4 due today.", each count a button that shows its set in the week's fold (on Home, on the app page).
 * On the card: its month and which week it is, with ‹ ›; its seven days as tiles, each with how many of each list are
 * still to do, or a tick; a dot for each week of the month; and the day picked, today by default and folded, under
 * them, or the summary's set in its place. Two weeks back to four ahead, by the arrows only: its pager takes no swipe,
 * so a swipe on it moves Home to the next app, and still glides to the week the arrows step to (`poc.html` v58
 * tdWeekGo).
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
    reads: {
      ...reads("week"),
      ...Object.fromEntries((Object.keys(SET_DAYS) as When[]).flatMap((when) => [[`${when}Work`, setRead("work", when)], [`${when}Personal`, setRead("personal", when)]])),
      aheadWork: aheadRead("work"),
      aheadPersonal: aheadRead("personal"),
    },
    state: {
      wk: { type: "period", default: "current" },
      day: { type: "date", default: null },
      dayOpen: { type: "bool", default: false },
      set: { type: "text", default: null },
    },
    // Another week picks nothing, and back on this one today is picked again, folded. A set shown stays.
    pages: { by: "week", state: "wk", from: -2, to: 4, onSwipe: [{ do: "set", state: "day", to: null }, { do: "set", state: "dayOpen", to: false }] },
    tree: {
      b: "stack",
      id: "page",
      kids: [
        // An older build leaves it out: the card is whole without it.
        {
          b: "dueSentence",
          id: "summary",
          optional: true,
          sets: SETS,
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
                    { b: "weekTiles", id: "tiles", lists: LISTS, pick: "day", show: "dayOpen", set: "set", today: "Today", free: "Free", allDone: "All done", dots: true },
                    {
                      b: "dayList",
                      id: "day",
                      lists: LISTS,
                      pick: "day",
                      show: "dayOpen",
                      today: "Today",
                      empty: "Nothing planned",
                      ...DAY_ROWS,
                      set: "set",
                      sets: SETS,
                      tomorrow: "Tomorrow",
                      one: "to-do",
                      many: "to-dos",
                      allDone: "All done",
                    },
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

