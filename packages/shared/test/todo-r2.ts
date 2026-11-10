// To-do's week card as revision 2 of the template had it (packages/shared/src/templates/todo.ts before revision 3,
// prototype v68), frozen: an app adopted from revision 2 holds it in its components until it is upgraded, so the checks
// and the phone's blocks must still take it. Revision 3 left the month card as it was.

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
/**
 * A list's to-dos still to do beyond the week (`poc.html` tdInSet): dated before today (overdue) or from today on, with
 * no end (upcoming). An undated one is in neither. The 24 soonest, and how many there are.
 */
const setRead = (table: string, when: "overdue" | "upcoming") => ({
  table,
  kind: "rows",
  period: when === "overdue" ? { by: "calendar", preset: "today", offset: -1, upTo: true } : { by: "calendar", preset: "today", onward: true },
  filters: [DATED, OPEN],
  sort: { field: "date", direction: "asc", then: "time" },
  limit: 24,
  // Only the app page's summary and the week's fold read it.
  home: false,
});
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
 * The summary's two sets (`poc.html` tdSummary, tdSetList): what's overdue, in red, and what's coming up, in the app's
 * colour, each across both lists. The summary counts them; the week's fold shows the one picked.
 */
const SETS = [
  {
    key: "overdue",
    label: "Overdue",
    word: "overdue",
    tone: "over",
    empty: "Nothing overdue",
    lists: [
      { label: "Work", rows: "$read.overWork", tone: "list1", subField: "type" },
      { label: "Personal", rows: "$read.overPersonal", tone: "list2" },
    ],
  },
  {
    key: "upcoming",
    label: "Upcoming",
    word: "upcoming",
    tone: "accent",
    empty: "Nothing upcoming",
    lists: [
      { label: "Work", rows: "$read.upWork", tone: "list1", subField: "type" },
      { label: "Personal", rows: "$read.upPersonal", tone: "list2" },
    ],
  },
];

/**
 * The week (`poc.html` tdSummary, tdWeekCard), first on Home and on the app page. On the app page alone, over the card:
 * "You have 1 overdue item and 16 upcoming items", each count a button that shows its set in the week's fold. On the
 * card: its month and which week it is, with ‹ ›; its seven days as one table, each with how many of each list are still
 * to do; and the day picked, today by default and folded, under them, or the summary's set in its place. Two weeks back
 * to four ahead, by the arrows only: its pager takes no swipe, so a swipe on it moves Home to the next app, and still
 * glides to the week the arrows step to (`poc.html` v58 tdWeekGo).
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
      overWork: setRead("work", "overdue"),
      overPersonal: setRead("personal", "overdue"),
      upWork: setRead("work", "upcoming"),
      upPersonal: setRead("personal", "upcoming"),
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
          b: "dueSummary",
          id: "summary",
          optional: true,
          sets: SETS,
          set: "set",
          lead: "You have",
          and: "and",
          item: "item",
          items: "items",
          none: "no",
          empty: "Start by creating your first to-do",
          clear: "Nothing coming up",
          hint: "Speak into the app",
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
                    { b: "weekTiles", id: "tiles", lists: LISTS, pick: "day", show: "dayOpen", set: "set", today: "Today", free: "Free", allDone: "All done" },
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
