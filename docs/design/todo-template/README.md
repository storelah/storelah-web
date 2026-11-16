# The To-do template: exact design and feel

The founder approved this design on 2026-11-06: "I AM VERY HAPPY WITH THE CURRENT STATE OF THE NEW TODO APP template."
and revised it over five comment rounds on 9 Nov 2026 (prototype v69). **Build to it. Don't reinterpret it.**

- **The reference is the To-do of [`poc.html`](../expenses-template/poc.html)**, the one prototype that holds both
  templates (the "Templates" artifact, version 70: v68 with the founder's rounds of 9 Nov, then the board's rounds 11 to
  35 of 10 to 16 Nov, which give To-do's week its name and Today button, its list as a checklist with a tree, and a
  preview before edit). Open it in a browser and use
  the side panel's To-do jumps: Template (`td-template`), Home (`td-home`), To-do (`td-app`), Data (`td-data`) and Empty
  (`td-empty`, To-do with no to-dos; "Start over" brings the sample back). Its code is the `td`-prefixed module:
  `TD_SEED`, `TD_SETS`, `tdInSet`, `tdSummary`, `tdSetList`, `tdWeekTiles`, `tdWeekDots`, `tdWeekLabel`, `tdDayList`,
  `tdWeekCard`, `tdMonthCard`, `tdMonthHead`, `tdMonthPage`, `tdCalSummary`, `tdCalCard`, `tdRecentList`, `tdRecentRow`,
  `tdAgo`, `tdDue`, `tdDataView`, `tdSettingsView`, `tdSheet`, `tdSave`, `tdAct` and `SCREENS.todoTpl`. When this page
  and the prototype disagree, the prototype wins.
- **The phone app draws version 69**: the summary and its sets on the app page and Home, the week as seven tiles with
  Today's badge on its corner, its dots and today folded, the month with its date large, its key under the grid and the
  months either side left out, Settings, and To-do's orange from its header to its receipt, its ticks and its drawer
  (block catalogue 5, To-do revision 3: section 11 of
  [`template-foundation.md`](../../architecture/template-foundation.md)). Two things it doesn't match yet. The status bar's
  words are dark on the orange header, at rest and scrolled: on iOS 27 the system picks their colour from what is under
  them, and it reads To-do's bright orange as a light ground. It draws them white over darker ground (the drawer's
  scrim, Notifications' black), and also while the page is pulled down past its top, turning them dark again once it
  settles: the system makes that flip, not the app, as the orange still fills the top while pulled. The app's own
  status bar style has no effect there (a light style set every half second changed nothing), so white words need a
  native change: each screen setting its own style (`UIViewControllerBasedStatusBarAppearance`), with Home,
  Notifications, Settings, every app page and the recording veil each saying theirs. And the phone is light only, so the prototype's dark look waits for a dark
  theme.
- **Terms** are in [`CONTEXT.md`](../../../CONTEXT.md): a **List** is one of To-do's tables, Work or Personal.
- **The spec** is `packages/shared/src/templates/todo.ts`; how it's built is section 11 of
  [`template-foundation.md`](../../architecture/template-foundation.md). Revision 4 adds its notification rules and
  its card on Home's apps page, as data (`TODO_NOTIFY`, `TODO_CARD`; [`notifications.md`](../../architecture/notifications.md)).
- **Implementing a screen?** Screenshot it beside the prototype and iterate until they match.

## How it should feel

Expenses' rules hold here too ([its README](../expenses-template/README.md)); these are the ones To-do leans on.

1. **Screens, not explanations.** The week is a table of seven days and a list; nobody reads how it works.
2. **Say it as it comes.** "Dentist Thursday 3pm" lands on Thursday at 3 pm, in Personal. Nothing asks for a list, a
   type or a time first.
3. **Forgiving.** A to-do said with no day is today's; a day or a time said is followed. One left with no day by hand
   (the drawer's "No date") is fine: it waits in Data and in Recently added. A late one stays on its day.
4. **What's next, at a glance.** One sentence says what's overdue and what's due next: today, else tomorrow, else the
   rest of this week. Each day says how many of each list are still to do, or a tick: grey when it's free, orange when
   all are done.
5. **Details on tap.** A day in the week opens its list; a count in the summary opens its set; a row opens its drawer;
   ticking is one tap, with Undo.
6. **One fact, once.** A day's count is a number and its list's word, quiet in grey, in To-do's ink on the day picked;
   never a badge and a word and a ring. The one badge is Today's: the day's total still to do.
7. **Colour carries meaning.** Orange is the app: its header, its receipt, the week, the month, the ticks and Today's
   badge. On the month's badges, blue is Work and orange is Personal. Red is overdue. Green says the week is caught up.

## The lists

- **Two lists, Work and Personal**, each its own open table, in that order (`layout.lists`).
- **A to-do** is what (text), its day (`date`: today when none is said, and the server dates it today when the model
  leaves it out; none only when the drawer's "No date" leaves it so), its time (`time`, "HH:MM" wall-clock text, none
  until said) and whether it's done. A Work to-do also has a type: Meeting, Email, Task (the default) or Idea.
- **Moving a to-do between lists** keeps it and when it was added. Going to Personal drops its type; going to Work it's a
  Task unless one was said.
- **Only dated to-dos are on a day.** Said ones always are (today unless another day is said); one left undated in the
  drawer is on no tile, in no count and on no calendar date.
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

- **Home's apps page** (`appsGrid`, the side panel's "Home › Apps" jump), first, before Expenses and To-do, where
  Home opens: as [Expenses' README](../expenses-template/README.md) says it (v70). In Up next, To-do's items are each
  overdue to-do ("Overdue since 13 Nov", its words red), then each due today ("Today, 8 pm", or "Due today" with no
  time), and tomorrow's ("Due tomorrow") once today holds nothing, no to-do and no commitment leaving; each a card with
  To-do, its title, and Done, which ticks it. To-do's card is its orange palette: how many are due on the nearest day
  with any ("4 due today", "1 due tomorrow", "1 due Tue 17", never an overdue one) and that day's first to-do behind a
  ring that ticks it, else "Open list". At 08:00 one line is stored in Notifications, "4 due today", while something
  is.
- One slide per app, as Expenses: To-do's slide is the summary, the week card, the dots and "Open ›", then the receipt.
- **The summary**, below, as on the app page: a count tapped opens To-do's page with its set shown in the week's fold.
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
Then the summary, the week and the month. The layout is the template's: no column editing, no card removal or reorder.
**Settings** lists Work and Personal with how many to-dos each holds, Claude ("Connected" or "Not connected") and "Made
from: To-do template".

**The summary** (`tdSummary`), first on the app page and on To-do's Home slide, plain on the page (not a card).

- **One sentence**: "You have **1 overdue item** and **4 due today**." With none due today, the second count is "**2
  due tomorrow**"; none tomorrow either, "**3 more this week**", the rest of this week after tomorrow. With nothing left
  this week, the sentence's second part is "You're all caught up this week." in green (`--c-left`): "You have **1
  overdue item**. You're all caught up this week.", or the green line alone with nothing overdue either. "item" for one
  overdue. Overdue is not done and dated before today. An undated to-do is in none of them. There is no line under it
  ("16 upcoming in all" is gone).
- **Each count is a soft button** in its colour: overdue red on a light red tint, the others To-do's orange ink on a
  light orange tint; the last keeps the full stop after it. It never breaks across lines. A tap picks it (a stronger
  tint of its colour, no outline), shows its set open in the week's fold ("Overdue", "Today", "Tomorrow" or "This
  week") and scrolls the week's top to just under the bar; the picked one again goes back to the day. While its set is
  shown a count keeps its button, pressed, even once its last to-do is ticked ("no overdue items", "none due today",
  "none due tomorrow", "no more this week"). The numbers follow every tick. On Home a tap opens To-do's page with that
  set shown.
- **Nothing to show**: centred, "Start by creating your first to-do" when there are no to-dos at all, or "Nothing coming
  up" when all are done or undated; "Speak into the app" under it, and the speak button's wave in grey under that.

**1. The week** (`tdWeekCard`), on Home, the app page and the template's phone.

- **Header**, in Expenses' pay-month header type: the month the week's Thursday is in ("November", 26/32 semibold),
  under it with no gap "This week", "Next week", "Last week" or "23 – 29 November" (15/20 grey); ‹ › of 32 px level
  with the month. Two weeks back to four ahead, by the arrows only, gliding to the week: the week takes no swipe, so a
  sideways swipe on it moves Home to the next app, and on the app page it does nothing.
- **Seven white tiles**, four a row: Mon to Thu, then Fri to Sun, with no eighth. 6 px between them across and down,
  radius 12, no borders or hairlines, on the card's grey. Each day: the short day ("Mon", regular, `--ink-3`; "Today" in
  To-do's orange ink at weight 500), then for each list with to-dos still to do that day, its number and its word ("2
  Work", "2 Personal") in light grey (`--ink-3i`), in To-do's orange ink on the day picked; else a plain tick centred
  under the day: grey with nothing that day, To-do's orange when all are done, read out as "Free" or "All done". Today
  also has an orange badge (white number, 20 px, a 2 px ring of the card's grey) of how many are still to do, sitting on
  the tile's top-right corner, 6 px out (not on the template's small phone, which has no room for it).
- **The picked tile** takes a soft orange fill (12% of To-do's orange over white), no ring. Today is picked by default,
  its list folded; another week picks nothing; back on this week, today is picked again, folded.
- **The week's dots**, under the tiles: one per week of the shown week's month (a week is its Thursday's month's), the
  shown week a 16 px orange dash, the others 6 px grey dots. They follow the arrows.
- **The picked day**, under a hairline: "Today 15th Nov" or "Tuesday 10th Nov", with a chevron that folds its list. A tap
  on another day picks and opens it; on the picked one it folds or opens it. The list: a "Work" section, then
  "Personal", each row a tick, the title, a Work to-do's type under it, and its time as a soft grey badge on the right.
  Timed ones first, soonest first. A tap edits the row. "Nothing planned" when the day has none.
- **A set from the summary** (app page only) takes the day's place, open: "Overdue" (in red), "Today", "Tomorrow" or
  "This week", how many are left small beside it ("1 to-do", "4 to-dos", "All done"), and the chevron that folds it. Its
  to-dos by day, soonest first, each day under a section name ("Friday 13th Nov", "Tuesday 17th Nov"; Today's and
  Tomorrow's don't repeat their day); rows as the day's,
  the caption the list and type ("Work · Task", "Personal"). While a set shows, no day is picked; a tap on a day goes
  back to that day, open, and unpicks the summary's button. A tick strikes the row through and keeps it in the set, with
  Undo. The week's arrows leave the set as it is.

**2. The month** (`tdMonthCard`), on the app page only: Expenses' calendar for to-dos, with its own header and weekday
bar (Expenses' calendar keeps its own).

- **Header**: the date picked, large in To-do's orange ink, with "November 2026" under it. With none picked, today's date
  on this month; on another month, its name in the same large type ("December") with just the year under it. ‹ › of
  32 px, level with the large line. The month before to two ahead, on a pager.
- **Weekdays**: "Mon" to "Sun", Monday first, in a soft rounded bar of To-do's orange.
- **Grid**: each date with a badge per list of how many are still to do; today a filled orange circle. No leading zeros.
  The dates of the months either side aren't shown: their cells in the first and last weeks stay empty.
- **The key**, under the grid: a dot and a word for Work and Personal.
- **A tapped date** (again to unpick it): the header's large date follows it; under the key, "**15th November** to-dos",
  then a card per list with to-dos that day, its name and "2 to do" with the badge, or "All done", opening in place
  into its rows (as the week's), one at a time. "Nothing planned" when the date has none. Leaving a month clears the
  date picked on it. No "Create" button: to-dos are added by speaking.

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
| To-do's orange `--c-spent`: today's circle, ticks, Today's badge, the picked day's fill (12% over `--bg`), a set's button tint, the shown week's dash | `#f76707` | `#ffc078` |
| To-do's ink `--td-accent-ink`: "Today", the picked day's counts, the month's large date and weekdays, a set's button words | `#c2410c` | `#ffc078` |
| To-do's orange: the header, the receipt `--paper` | `#f76707` | `#f76707` |
| Header bar scrolled, glass `--paper-glass` | `rgba(247, 103, 7, .9)` | same |
| Overdue `--c-over`: its button's words, its tint (12% over `--bg`, 24% picked), "Overdue" | `#dc2626` | `#f87171` |
| Today's badge | To-do's orange, white number, a 2 px ring of `--surface` | same |
| A day's counts, a free day's tick | `--ink-3i` | same |
| "You're all caught up this week." `--c-left` | `#1baf7a` | `#22b582` |
| Time badge | 7% `--ink` over `--surface`, `--ink-2` text | same |

- **The summary**: 22/30 semibold; its words and buttons wrap as one row, 8 px apart across and down, so a wrapped button
  starts at the text's left edge; 4 px above and below it, 20 px above the week card. A button 30 high, radius 9,
  padding 0 9; the upcoming tint 26% when picked. Nothing to show: 20/26 semibold, "Speak into the app" 16/22 `--ink-3`
  4 px under it, the 28 px wave in `--ink-3i` 12 px under that.
- **The week's tiles**: `--bg` tiles on the grey card, radius 12, 6 px apart, no lines. Tiles at least 88 high, padding
  9/7. The day 16/20 regular `--ink-3` ("Today" weight 500 in To-do's ink); a count's number 15 semibold, its word 12/18,
  both `--ink-3i`, both To-do's ink on the day picked; a tick 14 px in a 24 px box, centred under the day. Today's badge
  20 high, at least 20 wide, radius 10, 11 px semibold, at top −6 and right −6 of the tile, ringed 2 px in `--surface`.
  The template's small phone leaves the badge out. The dots 10 px under the tiles, 6 px apart; the day 12 px under them.
- **Glass buttons** (back, Claude, the gear): Expenses' glass; on the orange header, a frosted white (80%) with dark
  icons.
- **The day list** (and a set, in its place): its head at least 52 high, the weekday (or "Overdue" in `--c-over`, or
  "Upcoming") 17/22 medium and the date (or count) 14/18 `--ink-3`, 8 px apart; the chevron turns 180° open. Section
  names 14/18 medium `--ink-3`. Rows at least 52 high, hairlines between: a 24 px round tick (a 1.5 px ring, filled in
  To-do's orange when done), the title 17/22, the type 14/18 `--ink-3`, the time badge 24 high, radius 8, 13/24
  medium. A done title is `--ink-3`, struck through.
- **The month**: the large line 40/44 semibold, −1.2 px letter-spacing, in `--td-accent-ink`; the month and year 16/22
  medium `--ink`; ‹ › centred on the large line. The weekday bar 30 high, radius 10, 10% of `--cal-accent` over
  `--surface`, its names 13/18 medium in `--td-accent-ink`, 16 px under the header; the dates 8 px under it, 64 high.
  Spill-over dates `--ink-3i`. Badges 20 high, at least 20 wide, radius 10, 12 px semibold; 22 high in a list's card.
  The key 4 px under the grid: dots 8 px in each list's ink, words 13/18 `--ink-3`.
- **Recently added** rows: padding 9/0, the title 17/22 semibold, how long ago 14/18 in `--paper-ink-3` (white on
  To-do's receipt); the due line 15/20 semibold and its time 13/16, right-aligned.

## What the prototype leaves open

Each is one rule to change.

| Question | Default |
|---|---|
| Time zone | Malaysia's (APP_TZ) for today, Monday-first weeks, "added", overdue and upcoming; a time is wall-clock text |
| What "This week" holds | The rest of this week after tomorrow, Monday-first; none of it from Saturday on |
| A to-do said with no day | Today (APP_TZ): the date field's description tells the model, and the server fills today when it's left out |
| Undated to-dos in reads | Only the drawer's "No date" makes one. A row's stored date falls back to when it was added, so every read asks for a date |
| More than 24 to-dos of a list on one day | Show 24, then "and N more in Data" |
| Recently added depth | The newest 50 of each list; older ones in Data |
| A to-do said with no "done" | Still to do |
| Moving a to-do | Through the edit's PATCH with the list's table: one write, the same id |

## Don't build

Leftovers in the prototype from earlier rounds: the Work and Personal toggle over Recently added (`.useg`, `.uhead`),
its day groups (`.tsum`), "late" sections (`.tsec.late`), a list tag on rows (`.tag`, `tdRow`'s `withList`), the day
tint (`--day-tint`) and the plain time (`.tm`).
