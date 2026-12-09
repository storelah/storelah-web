/**
 * To-do as a v2 template (docs/design/todo-template/README.md; the approved design is the To-do of
 * docs/design/expenses-template/poc.html): Lim's two lists, Work and Personal, as open tables; the week, first on Home,
 * and the month, each to-do on its day; Data with both tables and their forms. It has no setup and no engine, so "Use
 * this template" makes it as it is, one To-do per account. Its layout is fixed: the cards lean on each table's date,
 * time and priority. Published from the web's src/lib/templates/defaults.ts. Here because the tests of this package and the
 * phone read it too. Nothing that runs on the phone imports it: it reaches an app as a template, through the API.
 */
import type { HomeCardConfig, NotifyConfig } from "../notify/rules";
import { NOTE_MAX, type TemplateSpec } from "./spec";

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

/**
 * A day with no to-dos (`poc.html` tdFree): "No to-dos" on any day, and "Nothing to do yet" while neither list holds any
 * (round 93; before it, "You're free today", a day by name under the strip and "No to-dos yet"). The keys stay, so an
 * older build reads them as it did.
 */
const FREE = {
  // Round 93 (board v120 tdFree): one pattern, "No <what>", and never the day, which is on show beside it; "Nothing to
  // do yet" while the lists hold none.
  today: "No to-dos",
  tomorrow: "No to-dos",
  later: "No to-dos",
  past: "No to-dos",
  laterOn: "No to-dos",
  pastOn: "No to-dos",
  none: "Nothing to do yet",
};

/** Work, then Personal, each by its tone. */
const LISTS = [
  { label: "Work", days: "$read.work", tone: "list1" },
  { label: "Personal", days: "$read.personal", tone: "list2" },
];
/**
 * A day's to-dos: a tap opens one, its tick marks it done; a High priority shows "High priority" on its row (round 51;
 * round 93: the same words as the preview's badge), Low and Normal nothing.
 */
const DAY_ROWS = {
  titleField: "what",
  timeField: "time",
  tap: [{ do: "openRow", row: "$item.id" }],
  tick: [{ do: "toggleDone", row: "$item.id" }],
  more: "and {item.more} more in Data",
  badge: { field: "priority", is: "high", text: "High priority" },
};

/** A set's lists: Work's and Personal's rows read for it (`$read.todayWork`). */
const setLists = (when: When) => [
  { label: "Work", rows: `$read.${when}Work`, tone: "list1" },
  { label: "Personal", rows: `$read.${when}Personal`, tone: "list2" },
];

/**
 * The summary's sets (`poc.html` v69 tdSummary, tdSetList): what's overdue, in red, then today's, tomorrow's and the
 * rest of this week's, in the app's colour, each across both lists. The summary says what's overdue and the first of
 * the others with any left ("4 due today"); the week's fold shows the one picked, a single day's with no day over it.
 */
const SETS = [
  { key: "overdue", label: "Overdue", word: "overdue", tone: "over", empty: "No overdue to-dos", lists: setLists("over") },
  { key: "today", label: "Today", word: "due today", tone: "accent", empty: "No to-dos today", soon: true, oneDay: true, noun: false, none: "none", lists: setLists("today") },
  { key: "tomorrow", label: "Tomorrow", word: "due tomorrow", tone: "accent", empty: "No to-dos tomorrow", soon: true, oneDay: true, noun: false, none: "none", lists: setLists("tomorrow") },
  { key: "week", label: "This week", word: "more this week", tone: "accent", empty: "No more to-dos this week", soon: true, noun: false, lists: setLists("week") },
];

/**
 * The week (`poc.html` v70 tdSummary, tdWeekCard), first on Home and on the app page, on the page with no card of its
 * own (the founder, 15 Nov). Over it, on both: "You have 1 overdue item and 4 due today.", each count a button that
 * shows its set in the week's fold (on Home, on the app page). Then its month and which week it is ("This week", else
 * its dates, with a Today button away from it), with ‹ ›; its seven days as tiles, each with how many of each list are
 * still to do, or a tick; and the day picked, today by default and folded, under them, or the summary's set in its
 * place: one checklist in time order, which a button groups by list. Two weeks back to four ahead, by the arrows only:
 * its pager takes no swipe, so a swipe on it moves Home to the next app, and still glides to the week the arrows step
 * to (`poc.html` v58 tdWeekGo).
 */
export const WEEK_CARD = {
  type: "blocks" as const,
  version: 1,
  title: "Schedule",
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
      // The day's and the set's to-dos grouped by list, for both, until the tree button is tapped again.
      group: { type: "bool", default: false },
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
          // Revision 10 (board round 75b): no full stops. With no to-dos at all this build says nothing (the day says
          // it once) and with none coming up only `clear`; `empty` and `hint` stay for an older build.
          empty: "Start by creating your first to-do",
          clear: "Nothing coming up",
          hint: "Speak into the app",
          caughtUp: "You're all caught up this week",
          ahead: ["$read.aheadWork", "$read.aheadPersonal"],
        },
        // Revision 10 (board round 78, tdWeekCard): the week in a card titled "Schedule", its top line under the summary.
        {
          b: "card",
          id: "card",
          kids: [
            { b: "title", id: "title", text: "Schedule" },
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
                    // v88 `.wk-head`: the week's name alone, on the middle of ‹ ›, and Today away from this week. An older
                    // build draws `text` and ‹ ›.
                    { b: "monthHeader", id: "head", text: "{page.range}", size: "title", arrows: true, today: "Today", home: { pick: "day", set: "set" } },
                    { b: "weekTiles", id: "tiles", lists: LISTS, pick: "day", show: "dayOpen", set: "set", today: "Today", free: "Free", allDone: "All done", strip: true },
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
                      group: { state: "group", label: "Group by list", other: "Other" },
                      bare: true,
                      free: FREE,
                      add: "Add a to-do",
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

/**
 * The month (`poc.html` v88 tdMonthHead, tdMonthPage, SHEETS["td-day"]; rounds 49 to 66): its name ("November", with
 * the year when it isn't this one) with ‹ ›; each date shaded by how many of its to-dos are left, 1 to 5 or more, the
 * key under the grid; the day in focus on a soft blue disc. A tap on a date opens it in a sheet: one list in time order,
 * or "You're free today" with a button that adds a to-do on that day. The month before to two ahead. An older build
 * draws revision 7's badges and a card per list under the grid.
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
        // Revision 10 (board round 78, tdMonthCard): "Calendar" over the month's name.
        { b: "title", id: "title", text: "Calendar" },
        {
          b: "pager",
          id: "months",
          kids: [
            {
              b: "stack",
              id: "month",
              kids: [
                // `.wk-head .tmh-m`: the month's name, ‹ ›. An older build draws `text` and ‹ ›.
                { b: "monthHeader", id: "head", text: "{page.name}", size: "title", year: true, arrows: true },
                // `.cal-grid`, `.cd.ld1` to `.ld5`, `.dc-key5`. An older build draws its badges and the lists' key.
                { b: "monthGrid", id: "grid", lists: LISTS, pick: "calDay", key: true, shade: { label: "To-dos", steps: ["1", "2", "3", "4", "5+"] } },
                // SHEETS["td-day"]: tdLines, tdFree. An older build draws a card per list under the grid.
                {
                  b: "listCards",
                  id: "day",
                  lists: LISTS,
                  pick: "calDay",
                  in: "sheet",
                  today: "Today",
                  head: "**{item.date|dayMonth}** to-dos",
                  empty: "Nothing planned",
                  free: FREE,
                  add: "Add a to-do",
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

/** What a to-do is, in both lists. */
const WHAT = { key: "what", label: "What", type: "text" as const, description: 'The to-do, in a few words, e.g. "Standup" or "Email Aisyah the pricing deck"', options: {} };
/** Said with no day, a to-do is today's: the model is told so, and the server fills today when it leaves it out. */
const DATE = { key: "date", label: "Date", type: "date" as const, description: 'The day it is due or happens, e.g. "Thursday" or "by Friday"; today when no day is said', options: { defaultNow: true } };
/**
 * A to-do's time of day, a clock field (revision 11, round 93): "HH:MM" or none, checked at save on every path (voice,
 * the drawer, an AI client), so a time read from digits said as a code ("06:86") is never stored.
 */
const TIME = { key: "time", label: "Time", type: "text" as const, description: 'The time of day it happens, as 24-hour "HH:MM", e.g. "15:00" for 3pm; empty when no time is said', options: { clock: true } };
const DONE = { key: "done", label: "Done", type: "boolean" as const, description: 'Whether it is done: true for something said as done ("called the bank, done"), false for a new to-do', options: {} };
/** A to-do's Notes (round 44): its details, in the person's words; empty unless said. Never needed to save. */
const NOTES = { key: "notes", label: "Notes", type: "text" as const, description: 'Any details about the to-do beyond what it is, e.g. "Use the November prices, and copy Farid"; empty when none are said', options: {} };
/**
 * A to-do's priority (round 51, the founder: "a label that shows importance, from low, normal, high, decided with the
 * internal prompt of the system"): on both lists, in place of Work's type. The capture picks it from what was said,
 * through this description and the choices'; Normal when nothing says otherwise. Only High shows on a row.
 */
const PRIORITY = {
  key: "priority",
  label: "Priority",
  type: "select" as const,
  description:
    'How much it matters, from how it was said: High when said to be urgent, important, a priority or ASAP ("urgent: send the invoice"); Low when said to be no rush or low priority; else Normal',
  options: {
    choices: [
      { value: "low", label: "Low", description: "Said to be low priority, not urgent, no rush, whenever or someday" },
      { value: "normal", label: "Normal", description: "Nothing said about how much it matters: the usual" },
      { value: "high", label: "High", description: "Said to be urgent, important, a priority, ASAP or a must" },
    ],
  },
};

/** Data: open ones first, then by day and time, undated last, as the prototype lists them (tdDataView). */
const SORT = [
  { by: "done", dir: "asc" as const },
  { by: "date", dir: "asc" as const },
  { by: "time", dir: "asc" as const },
  { by: "entry", dir: "asc" as const },
];
/** A to-do's day and time, one "Due date" in Data and in its form (round 45: "When -> Due date"). */
const WHEN = { when: { date: "date", time: "time" }, label: "Due date" };
/**
 * The drawer: what it is, then its notes (round 45: "notes is supposed to be above when"), its priority (Normal for a
 * new one), then its due date, a day and a time, neither set until said.
 */
const drawer = (...fields: { field: string; default?: string }[]) => ({
  title: "New to-do",
  editTitle: "Edit to-do",
  fields: [
    { field: "what", placeholder: "Dentist", max: 60, empty: "Say what it is." },
    { field: "notes", label: "Notes", placeholder: "Add details", max: NOTE_MAX, lines: 4 },
    ...fields,
    { field: "date" },
    { field: "time" },
  ],
});
/**
 * A to-do's preview (`poc.html` tdView, round 45): its tick and title under To-do's badge, then its notes (nothing when
 * empty), then one badge (round 97, founder: "always have one badge present at all times only. Todo: due time/date"):
 * when it's due ("Due today, 8 pm", "Overdue, 13 Nov, 8 pm"; "No due date" when undated). "View info" folds its list
 * ("List: Work"), its priority ("Priority: Normal", one from before priority too), and when it was added and last
 * edited.
 */
const VIEW = {
  title: "what",
  tick: "done",
  rows: [{ field: "notes", label: "Notes" }],
  badges: [{ when: { date: "date", time: "time" }, label: "Due", none: "No due date" }],
  more: [
    { meta: "table" as const, label: "List" },
    { field: "priority", label: "Priority", or: "normal" },
    { meta: "added" as const, label: "Added" },
    { meta: "edited" as const, label: "Last edited" },
  ],
};
/** Data's columns on both lists (`poc.html` tdDataView): What, Priority ("Low", "High"; Normal empty), Due date, Done. */
const COLUMNS = [{ field: "what" }, { field: "priority", or: "normal" }, WHEN, { field: "done" }];
/** Both lists' data: Data's order and columns, the drawer, and the preview. */
const LIST_DATA = { sort: SORT, columns: COLUMNS, add: drawer({ field: "priority", default: "normal" }), view: VIEW };

/** Both lists: each to-do on its day and time, until it's ticked. */
const LISTS_DUE = { tables: ["work", "personal"], date: "date", time: "time", done: "done" };
/** Just its list, "Work" or "Personal" (the founder, 10 Nov): an overdue one says so only in its red date. */
const LIST_ONLY = ["{item.list}"];

/**
 * To-do's notification rules (docs/architecture/notifications.md): what's overdue, what's due today, and tomorrow's
 * once today's are all done, each a line on Home's apps page; and one stored line at 08:00, "4 due today".
 */
export const TODO_NOTIFY: NotifyConfig = {
  emoji: "📝",
  rules: [
    { id: "overdue", kind: "due", from: LISTS_DUE, when: "overdue", subject: "{item.what}", detail: LIST_ONLY },
    { id: "today", kind: "due", from: LISTS_DUE, when: "today", subject: "{item.what}", detail: LIST_ONLY, notice: { at: "08:00", text: "{due.today} due today" } },
    { id: "tomorrow", kind: "due", from: LISTS_DUE, when: "tomorrow", unless: ["today"], subject: "{item.what}", detail: LIST_ONLY },
  ],
};

/** To-do on Home's apps page (`poc.html` appsGrid): how many are due today, and how many are overdue. */
export const TODO_CARD: HomeCardConfig = {
  figure: "$due.today",
  caption: "due today",
  pill: [{ if: "$due.overdue", text: "{due.overdue} overdue" }, { text: "Nothing overdue" }],
};

export const TO_DO_SPEC: TemplateSpec = {
  specVersion: 2,
  // 2: prototype v68's week (the summary and its sets, today folded) and month (the date large, the key under the grid).
  // 3: v69's summary on Home too, with today's, tomorrow's and the rest of the week's sets, and the week's dots.
  // 4: the notification rules and Home's apps page's card (docs/architecture/notifications.md); the cards are 3's.
  // 5: v70's week, on the page with no card, named "This week" or by its dates, a Today button, no dots, its list a
  // checklist with a tree; and a row's preview before its form (`data.view`).
  // 6: round 44's Notes on a to-do (`notes`): a few lines in its form, under When in its preview.
  // 7: round 45's preview (title, notes, then badges: due date, list, type) and form (Notes after What, "Due date").
  // 8: v88's calendars (rounds 59 to 66): the month's name and the week's on one row with ‹ ›, the month shaded by
  // what's left, its date marks, and the day picked in a sheet.
  // 9: board v93's week (round 50 and later): one row of seven days (`weekTiles` strip), the day's to-dos under it with
  // no head of their own, in the day sheet's lines (`dayList` bare). An older build draws the tiles and the head. And
  // round 51's priority (`priority`, Low, Normal or High) on both lists in place of Work's type: a "High" badge on a
  // day's rows, the preview's badge, the form's row and Data's column. `templates:upgrade` adds the field; Work's `type`
  // leaves the spec, so an app from before keeps it and its values, stored, shown nowhere.
  // 10: board v103 (rounds 75b to 78): the week in a card titled "Schedule" under the summary, which has no full stops
  // and says nothing with no to-dos at all; "Calendar" over the month; "No to-dos yet" on a day while there are none;
  // the sets' empty words ("Nothing due today"). An older build draws the same blocks.
  // 11: round 93's time, a clock field (`options.clock`): only "HH:MM", the hour 00 to 23 and the minutes 00 to 59, is
  // saved. `templates:upgrade` gives both lists' time the option; a row saved before with another time keeps it, shows
  // no time, and saves its other edits (RecordSchemaOptions `kept`). An older build reads the option as nothing.
  // 12: board v127 (round 97): a to-do's preview has one badge, its due ("Overdue, 13 Nov, 8 pm") or "No due date" (a
  // `when` view line's `none`), its list and priority in View info (`data.view`). An older build ignores `none`, so an
  // undated to-do there shows no badge.
  revision: 12,
  layout: {
    fixed: true,
    lists: ["work", "personal"],
    home: {
      recent: { heading: "Recently added", title: "what", due: "date", time: "time", done: "done" },
      entries: { table: "work", title: "what", value: [{ field: "date", prefix: "Due" }], day: "added" },
      card: TODO_CARD,
    },
  },
  notify: TODO_NOTIFY,
  app: { name: "To-do", slug: "todo", description: "Your Work and Personal to-dos, on the day they're due.", icon: "check", iconColor: "blue", color: "blue", themed: true },
  collections: [
    {
      key: "work",
      label: "Work",
      description: 'Work to-dos, such as "standup at 10", "email Aisyah the pricing deck by Friday" or "urgent: send the invoice today": what, the day and time it is due when said, how much it matters, and whether it is done.',
      fields: [WHAT, DATE, TIME, DONE, NOTES, PRIORITY],
      write: "open",
      data: LIST_DATA,
    },
    {
      key: "personal",
      label: "Personal",
      description: 'Personal to-dos, such as "dentist Thursday 3pm", "collect the parcel at Pos Laju" or "buy Mum\'s birthday gift": what, the day and time when said, how much it matters, and whether it is done.',
      fields: [WHAT, DATE, TIME, DONE, NOTES, PRIORITY],
      write: "open",
      data: LIST_DATA,
    },
  ],
  components: [
    WEEK_CARD,
    MONTH_CARD,
    { type: "form", version: 1, title: "Add to Work", config: { collection: "work", submitLabel: "Add to Work" } },
    { type: "form", version: 1, title: "Add to Personal", config: { collection: "personal", submitLabel: "Add to Personal" } },
  ],
};

/** The template page's words (`poc.html` SCREENS.todoTpl). */
export const LIM_STORY =
  "Lim keeps two lists in his head. **Work**: standups, the deck due Friday, the idea he'll forget by lunch. **Personal**: the parcel at Pos Laju, the dentist on Thursday, dinner with friends. He says each one as it comes, and sees what's next.";
export const LIM_EXAMPLES = ["Dentist Thursday 3pm", "Email Aisyah the pricing deck by Friday", "Urgent: send the invoice today"];
