# The To-do template: exact design and feel

The founder approved this design on 2026-11-06: "I AM VERY HAPPY WITH THE CURRENT STATE OF THE NEW TODO APP template."
**Build to it. Don't reinterpret it.**

- **The reference is the To-do of [`poc.html`](../expenses-template/poc.html)**, the one prototype that holds both
  templates (published at https://claude.ai/artifact/7Fcg9E5LvWVcgoMNTStmTD, version 65). Open it in a browser and use
  the side panel's To-do jumps: Template (`td-template`), Home (`td-home`), To-do (`td-app`) and Data (`td-data`). Its
  code is the `td`-prefixed module: `TD_SEED`, `tdWeekTiles`, `tdWeekLabel`, `tdDayList`, `tdWeekCard`, `tdMonthCard`,
  `tdMonthPage`, `tdCalSummary`, `tdCalCard`, `tdRecentList`, `tdRecentRow`, `tdAgo`, `tdDue`, `tdDataView`, `tdSheet`,
  `tdSettingsView`, `tdSave`, `tdAct` and `SCREENS.todoTpl`. When this page and the prototype disagree, the prototype
  wins.
- **The phone app hasn't caught up yet.** It still draws version 57/58's look (blue, no coloured header, today's list
  open) until a later app MR brings it to this page.
- **Terms** are in [`CONTEXT.md`](../../../CONTEXT.md): a **List** is one of To-do's tables, Work or Personal.
- **The spec** is `packages/shared/src/templates/todo.ts`; how it's built is section 11 of
  [`template-foundation.md`](../../architecture/template-foundation.md).
- **Implementing a screen?** Screenshot it beside the prototype and iterate until they match.

## How it should feel

Expenses' rules hold here too ([its README](../expenses-template/README.md)); these are the ones To-do leans on.

1. **Screens, not explanations.** The week is seven tiles and a list; nobody reads how it works.
2. **Say it as it comes.** "Dentist Thursday 3pm" lands on Thursday at 3 pm, in Personal. Nothing asks for a list, a
   type or a time first.
3. **Forgiving.** A to-do with no day is fine: it waits in Data and in Recently added. A late one stays on its day.
4. **What's next, at a glance.** Each day says how many of each list are still to do, or "Free", or "All done".
5. **Details on tap.** A tile opens its day; a row opens its drawer; ticking is one tap, with Undo.
6. **One fact, once.** A list's count is a number in its list's colour, never a badge and a word and a ring. The one
   badge is Today's: a red count of what's still to do today, so a folded Today still says it.
7. **Colour carries meaning.** Orange is the app: its header, its receipt, the week, the month and the ticks. In the
   counts, blue is Work and orange is Personal. Red is only Today's count. Nothing else is coloured.

## The lists

- **Two lists, Work and Personal**, each its own open table, in that order (`layout.lists`).
- **A to-do** is what (text), its day (`date`, none until said), its time (`time`, "HH:MM" wall-clock text, none until
  said) and whether it's done. A Work to-do also has a type: Meeting, Email, Task (the default) or Idea.
- **Moving a to-do between lists** keeps it and when it was added. Going to Personal drops its type; going to Work it's a
  Task unless one was said.
- **Only dated to-dos are on a day.** An undated one is on no tile, in no count and on no calendar date.
- **Counts are what's still to do**: not done, dated that day. Done ones stay in the day's list, ticked and struck
  through. A late one stays on its own date.
- **One To-do per account.** Once added, the template page's button says "Open To-do".

## Flow

### Template page → Home

1. **Template page** (`SCREENS.todoTpl`): "To-do", "Storelah · New", a phone preview of To-do's Home in its orange (the
   week, then Recently added, top five), the Story, "Say it like this" (“Dentist Thursday 3pm”, “Email Aisyah the
   pricing deck by Friday”, “Idea: swipe to snooze”), then "Use this template".
2. **Use this template** makes the app as it is, with no setup, and lands on Home on To-do.

### Home

- One slide per app, as Expenses: To-do's slide is the week card, the dots and "Open ›", then the receipt.
- **The week card**, below.
- **Recently added** (`tdRecentList`), on the receipt: "Recently added" in Expenses' "Entries" type, with no count.
  One continuous list of every to-do, newest added first, Work and Personal together: no toggle, no day groups, no
  ticks. Each row: the title; under it how long ago it was added ("Just now", "10 mins ago", "12 hours ago", then "14th
  November" once a day has passed); on the right "Due today", "Due tomorrow" or "Due 20th Nov" with its time small under
  it, and nothing when undated. Done ones stay, struck through. A tap edits the row. "Nothing added yet" when empty.
  The receipt is To-do's orange, all its text white.
- **The floating bar** fades into the receipt's colour, blue to orange as Home moves from Expenses to To-do.

### To-do → Overview

The header is Expenses', in To-do's orange: the bar (back, Connect Claude, the gear for Settings, each a glass
button), then the big title "To-do" and "Overview | Data", white on the orange; scrolled, the bar keeps an orange glass.
The layout is the template's: no column editing, no card removal or reorder. **Settings** lists Work and Personal with
how many to-dos each holds, Claude ("Connected" or "Not connected") and "Made from: To-do template".

**1. The week** (`tdWeekCard`), on Home and the app page.

- **Header**, in Expenses' pay-month header type: the month the week's Thursday is in ("November", 26/32 semibold),
  under it with no gap "This week", "Next week", "Last week" or "23 – 29 November" (15/20 grey); ‹ › of 32 px level
  with the month. Two weeks back to four ahead, by the arrows only, gliding to the week: the week takes no swipe, so a
  sideways swipe on it moves Home to the next app, and on the app page it does nothing.
- **Seven white tiles**, four a row: Mon to Thu, then Fri to Sun, the eighth slot empty. Each tile: the short day ("Mon";
  "Today" in To-do's orange ink on today's), then for each list with to-dos still to do that day, its number in the
  list's colour and its word ("2 Work", "2 Personal"); else "Free" (nothing that day) or "All done" (only done ones). No
  circles. Today's tile also has a red badge over its top-right corner: how many are still to do today.
- **The picked tile** takes a soft orange fill (12% of To-do's orange over white), no ring. Today is picked by default,
  its list folded; another week picks nothing; back on this week, today is picked again, folded.
- **The picked day**, under a hairline: "Today 15th Nov" or "Tuesday 10th Nov", with a chevron that folds its list. A tap
  on another tile picks and opens it; on the picked tile it folds or opens it. The list: a "Work" section, then
  "Personal", each row a tick, the title, a Work to-do's type under it, and its time as a soft grey badge on the right.
  Timed ones first, soonest first. A tap edits the row. "Nothing planned" when the day has none.

**2. The month** (`tdMonthCard`), on the app page only: Expenses' calendar for to-dos.

- **Header**: "This November" (other months by name, the year only when it isn't this one), with a key beside it, a dot
  and a word for Work and Personal; ‹ › of 32 px. The month before to two ahead, on a pager.
- **Grid**, Monday first: each date with a badge per list of how many are still to do; today a filled orange circle.
- **A tapped date** (again to unpick it): "**15th November** to-dos", then a card per list with to-dos that day, its
  name and "2 to do" with the badge, or "All done", opening in place into its rows (as the week's), one at a time.
  "Nothing planned" when the date has none. Leaving a month clears the date picked on it.

### To-do → Data

Tabs Work and Personal, each with its count. Columns: Work's What, Type, When, Done; Personal's What, When, Done. When is
the day with its time ("15 November, 8 pm"); Done is a tick. Open ones first, then by day and time, undated last. The
bottom bar: "Search Work" (or Personal) and a round add button for the tab's list. A row opens its drawer. "No matches"
or "Nothing here yet" when empty.

### The drawer (`tdSheet`)

"New to-do" or "Edit to-do", in To-do's orange (Save and the chips picked): **What** (placeholder "Dentist"), **List**
chips (Work, Personal; a change moves the to-do), **Type** chips for Work only (Meeting, Email, Task, Idea; Task by
default), **When**: a date and a time, with a "No date" chip that clears both. A time with no date takes today. Save
says "Saved to Work" for a new one, "Saved" for an edit; an empty What says "Say what it is." under it. Edit has Delete,
with "Deleted" and Undo. A tick says "Done" with Undo.

## Visual values

| Token | Light | Dark |
|---|---|---|
| Work `--td-work` (badge fill, at the tint) | `#2196f3` | `#2196f3` |
| Work ink `--td-work-ink` (numbers, key dot) | `#0b5fb0` | `#9fd2ff` |
| Personal `--td-personal` | `#e8590c` | `#e8590c` |
| Personal ink `--td-personal-ink` | `#a94107` | `#ffbe94` |
| Badge tint `--td-tint`, of the list's colour over `--surface` | 16% | 28% |
| To-do's orange: the header, the receipt `--paper` | `#f76707` | `#f76707` |
| Ticks, today's circle, the picked tile's fill (12% over white) `--c-spent` | `#f76707` | `#ffc078` |
| "Today" on its tile, To-do's ink `--td-accent-ink` | `#c2410c` | `#ffc078` |
| Header bar scrolled, glass `--paper-glass` | `rgba(247, 103, 7, .9)` | same |
| Today's badge | `#dc2626`, white number | same |
| Time badge | 7% `--ink` over `--surface`, `--ink-2` text | same |

- **Tiles**: `--bg` on the grey card, radius 12, 6 px apart, at least 88 high, padding 9/8. The day 14/18 semibold; a
  count's number 15 semibold in its list's ink, its word 12/18 `--ink-2`; "Free" and "All done" 13/18 `--ink-3`.
  Today's badge 20 high, at least 20 wide, radius 10, 12 px semibold, 7 px over the tile's top and right edges, cut out
  of the card by a 2 px ring in `--surface`.
- **Glass buttons** (back, Claude, the gear): Expenses' glass; on the orange header, a frosted white (80%) with dark
  icons.
- **The day list**: its head at least 52 high, the weekday 17/22 medium and the date 14/18 `--ink-3`; the chevron turns
  180° open. Section names 14/18 medium `--ink-3`. Rows at least 52 high, hairlines between: a 24 px round tick (a 1.5 px
  ring, filled in To-do's orange when done), the title 17/22, the type 14/18 `--ink-3`, the time badge 24 high, radius
  8, 13/24 medium. A done title is `--ink-3`, struck through.
- **Month badges**: 20 high, at least 20 wide, radius 10, 12 px semibold; 22 high in a list's card. Dates 64 high. The
  key's dots 8 px in each list's ink, its words 13/18 `--ink-3`.
- **Recently added** rows: padding 9/0, the title 17/22 semibold, how long ago 14/18 in `--paper-ink-3` (white on
  To-do's receipt); the due line 15/20 semibold and its time 13/16, right-aligned.

## What the prototype leaves open

Each is one rule to change.

| Question | Default |
|---|---|
| Time zone | Malaysia's (APP_TZ) for today, Monday-first weeks and "added"; a time is wall-clock text |
| Undated to-dos in reads | A row's stored date falls back to when it was added, so every read asks for a date |
| More than 24 to-dos of a list on one day | Show 24, then "and N more in Data" |
| Recently added depth | The newest 50 of each list; older ones in Data |
| A to-do said with no "done" | Still to do |
| Moving a to-do | Through the edit's PATCH with the list's table: one write, the same id |

## Don't build

Leftovers in the prototype from earlier rounds: the Work and Personal toggle over Recently added (`.useg`, `.uhead`),
its day groups (`.tsum`), "late" sections (`.tsec.late`), a list tag on rows (`.tag`, `tdRow`'s `withList`), the day
tint (`--day-tint`) and the plain time (`.tm`).
