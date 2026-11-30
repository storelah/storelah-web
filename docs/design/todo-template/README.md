# The To-do template: exact design and feel

The founder approved this design on 2026-11-06: "I AM VERY HAPPY WITH THE CURRENT STATE OF THE NEW TODO APP template."
and revised it over five comment rounds on 9 Nov 2026 (prototype v69). **Build to it. Don't reinterpret it.**

- **The reference is the To-do of [`poc.html`](../expenses-template/poc.html)**, the one prototype that holds both
  templates (the "Templates" board, v64 of 26 Nov: v70, then the board's rounds 36 to 46 of 18 to 26 Nov, which give
  To-do Settings as its hub, week boxes that lead with the date, dropdowns for List and Type, a Reminders-style When,
  a Notes field, relative times, Done in Home's Messages ticking a to-do off, and, in round 46, its poster on Home's
  Shelf, its rows in Home's Recently added and its preview as a floating card). Open it in a browser and use
  the side panel's To-do jumps: Template (`td-template`), Home (`td-home`), To-do (`td-app`), Data (`td-data`) and Empty
  (`td-empty`, To-do with no to-dos; "Start over" brings the sample back). Its code is the `td`-prefixed module:
  `TD_SEED`, `TD_SETS`, `tdInSet`, `tdSummary`, `tdSetList`, `tdWeekTiles`, `tdWeekDots`, `tdWeekLabel`, `tdDayList`,
  `tdWeekCard`, `tdMonthCard`, `tdMonthHead`, `tdMonthPage`, `tdCalSummary`, `tdCalCard`, `tdRecentList`, `tdRecentRow`,
  `tdAgo`, `tdDue`, `tdDataView`, `tdSettingsView`, `tdSheet`, `tdSave`, `tdAct` and `SCREENS.todoTpl`. When this page
  and the prototype disagree, the prototype wins.
- **v60 is being built**: until its PRs merge, the phone draws v70, and where they differ v60 is the target.
- **The phone app draws version 70's week and previews** (To-do revision 5, the "Lists and previews" PR: section 11 of
  [`template-foundation.md`](../../architecture/template-foundation.md), [`mobile.md`](../../architecture/mobile.md)
  "Lists and previews"): the week on the page with no card, named "This week" or by its dates with a Today button away
  from it, no dots, its day a checklist in time order with a tree button, the empty days' picture, and a preview before
  every to-do's form. Before that it drew version 69: the summary and its sets on the app page and Home, the week as
  seven tiles with Today's badge on its corner, its dots and today folded, the month with its date large, its key under the grid and the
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

- **Home opens on the Shelf** (`appsGrid`, the side panel's "Home › Apps" jump, round 46), as
  [Expenses' README](../expenses-template/README.md) says it (v64): the wordmark, the messages pill, a poster per app,
  the dots and Recently added.
  - **To-do's poster** is its `poster` palette: `#ffb627` with `#3d1a00` words, its chip and button `#3d1a00`, rings
    `#cc5803 #e2711d #ff9505 #ffa716`. On it "To-do", "5" / "this week" (how many are still to do this week), "Add a
    to-do +", which opens the New to-do drawer in one tap, and **Open**, which pushes To-do's Home page.
  - **In Messages,** To-do's rows sit under its badge (`#ffb627` with `#3d1a00`), one line each: the title, and on the
    right "Overdue, 13th Nov", "Due today, 8 pm" (or "Due today" with no time), and tomorrow's ("Due tomorrow, 8 pm")
    once today holds nothing, no to-do and no commitment leaving. All in one grey, never red. **Done** ticks the row's
    ring and also ticks the to-do off in To-do: "Done, and ticked off in To-do · Undo", and Undo puts both back. Later
    hides it for a while. At 08:00 one line is stored in Notifications, "4 due today", while something is.
  - **In Home's Recently added,** a to-do's row is its badge, its title and when it's due ("Due today, 8 pm", "Due
    20th Nov, 5 pm", "Overdue, 13th Nov"; none when undated; "Done" once done), over "Added today, 9:20 am".
- **To-do's Home page**, pushed from its poster's Open (unchanged by round 46b): a round back button and "To-do", the
  summary, the week and "Open ›", then the receipt. A to-do spoken on the Shelf lands here.
- **The summary**, below, as on the app page: a count tapped opens To-do's page with its set shown in the week's fold.
- **The week**, below, with no card of its own.
- **Recently added** (`tdRecentList`), on the receipt: "Recently added" in Expenses' "Entries" type, with no count. One
  continuous list of every to-do, newest added first, Work and Personal together: no toggle, no day groups, no ticks.
  Each row: the title; under it when it was added, as a relative time ("Just now", "10 min ago", "2 hours ago",
  "Yesterday, 8:17 pm", "Fri, 8:17 pm", then "13 Nov, 8:17 pm"); on the right "Due today", "Due tomorrow" or "Due 20th
  Nov" with its time small under it, and nothing when undated. Done ones stay, struck through. A tap opens the row's
  preview. "Nothing added yet" when empty. The receipt is To-do's orange, all its text white.
- **The floating bar** fades into the receipt's colour on To-do's Home page, and into the page's white on the Shelf.

### To-do → Overview

The header is Expenses', in To-do's orange: the bar (back, Connect Claude, the gear for Settings, each a glass
button), then the title "To-do" in Large Title (34/41 bold, the buttons level) and "Overview | Data", white on the
orange; scrolled, the bar keeps an orange glass. Then the summary, the week and the month. The layout is the
template's: no column editing, no card removal or reorder.

**Settings** is To-do's hub, as Expenses' is: **Add**, two sticker tiles in To-do's oranges, **Work** ("Meetings and
tasks", a laptop) and **Personal** ("Errands and plans", a potted plant), each opening the New to-do drawer on that
list; **Connections** (Claude, "Connected" or "Not connected"); **About** (Template version, Author, Created, Storage
used); and a red **Delete app** with its alert and Undo.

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

**1. The week** (`tdWeekCard`), on Home, the app page and the template's phone, on the page with no card of its own
(the founder, 15 Nov).

- **Header**, in Expenses' pay-month header type: the month the week's Thursday is in ("November", 26/32 semibold),
  under it with no gap "This week" for this one, else its dates, "16 – 22 Nov" or "26 Oct – 1 Nov" (15/20 grey), as
  Calendar and Health name a week; away from this week a small **Today** button 10 px beside them (24 high, radius 12,
  600 13/24 in To-do's ink on 14% of its orange) brings it back, today picked and folded. ‹ › sit in the grid's eighth
  place, under Sunday's row's end: two halves of one grey tile, held still while the weeks glide. Two weeks back to four
  ahead, by the arrows and Today only, gliding to the week: the week takes no swipe, so a sideways swipe on it moves
  Home to the next app, and on the app page it does nothing.
- **Seven grey tiles**, four a row: Mon to Thu, then Fri to Sun, and the arrows' tile eighth. 6 px between them across
  and down, radius 12, no borders or hairlines, `--surface` on the page's white. Each day leads with its date at its top
  left (22/26 semibold), the short day under it (13/16, `--ink-3`; "Today" in To-do's orange ink), then for each list
  with to-dos still to do that day, its number and its word ("2 Work", "2 Personal") in light grey (`--ink-3i`), in
  To-do's orange ink on the day picked; else a plain tick centred under the day: grey with nothing that day, To-do's
  orange when all are done, read out as "Free" or "All done". On the grey tiles a day's counts take the darker grey
  (`--ink-3`, 4.9:1) until it's picked. Today also has an orange badge (white number, 20 px, a 2 px ring of the card's
  grey) of how many are still to do, sitting on the tile's top-right corner, 6 px out (not on the template's small
  phone, which has no room for it).
- **The picked tile** takes a soft orange fill (12% of To-do's orange over white), no ring. Today is picked by default,
  its list folded; another week picks nothing; back on this week, today is picked again, folded.
- **No dots or segment line** under the tiles (v70; revision 4's week, until upgraded, keeps its dots and its card).
- **The picked day**, 12 px under the tiles with no line: "Today 15th Nov" or "Tuesday 10th Nov", with a chevron that
  folds its list. A tap on another day picks and opens it; on the picked one it folds or opens it. The list is a
  **checklist**, one list in time order with Work's and Personal's together (timed ones first, soonest first): no fills
  or lines, each row at least 58 high, a 28 px circle in a lighter ring (`--tick-ring` #c4c4cc, #5a5a63 dark; filled
  orange with a white tick once done), the title (struck through once done), its time as plain grey words (15/20), and
  a chevron to its preview; a row lights up softly in grey while pressed. No "Work · Task" under it. A tap opens its
  preview. "Nothing planned" when the day has none, under a small picture of an empty calendar with a sun (moving
  gently, still under Reduce Motion).
- **The tree button**, 36 px round on the grey beside the open day's head (a stronger tint of To-do's orange while on),
  groups the list: "0/2 · Work" (how many are done, 16/22), then Work's types as small headings lined up with the titles
  ("Task", "Meeting", 13/18 grey, "Other" for none), then "0/2 · Personal" and its to-dos. It holds for the day and the
  summary's set alike, until tapped again.
- **A set from the summary** (app page only) takes the day's place, open: "Overdue" (in red), "Today", "Tomorrow" or
  "This week", how many are left small beside it ("1 to-do", "4 to-dos", "All done"), and the chevron that folds it. Its
  to-dos by day, soonest first, each day under a section name ("Friday 13th Nov", "Tuesday 17th Nov"; Today's and
  Tomorrow's don't repeat their day); rows as the day's checklist, with no caption. Grouped by the tree button, a set
  across days says each to-do's day under its title ("Fri 13 Nov"), the one place a row shows its day. "Nothing
  overdue", "Nothing today" and the rest under the empty calendar's picture. While a set shows, no day is picked; a tap
  on a day goes back to that day, open, and unpicks the summary's button. A tick strikes the row through and keeps it in
  the set, with Undo. The week's arrows leave the set as it is.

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
bottom bar: "Search Work" (or Personal) and a round "+" that goes to Settings; a to-do saved from there comes back to
Data, on the list it went to, the new row highlighted ("Saved to Work"). A row opens its preview. "No matches"
or "Nothing here yet" when empty.

### The preview (`tdView`, `viewSheet`)

A tap on a to-do, wherever it is (the week, a set, the month, Recently added, Data), opens it read only first, in the
same design as every template's rows (the founder, 15 and 16 Nov; round 45, 25 Nov: "just show the values"). A band in
To-do's palette (#cc5803 with a shade on its text side, the four lighter oranges as rings from its top-right corner) is
the header only: a glass ✕, "To-do" (17/22 semibold, white, centred) and a white Edit pill. Under it the values with
no labels: the tick and the title (22/28 bold; the tick ticks it, the title struck through, the tick popping), then
the **Notes** as plain words when it has any, then badges (`.tbadge`): the due date ("Due today, 8 pm"; "Overdue
since 13 Nov" in red words), the list ("Work") and a Work to-do's type ("Task"). "Show more", on the right, opens
"Added: 2 hours ago" and "Last edited: …"; it stays open while the sheet is.

**The preview floats** (round 46b), as every template's does ([Expenses' README](../expenses-template/README.md),
Drawers): a card that grows out of the tapped row and settles 43 px above the screen's middle, 16 px in from the
sides, radius 28, with no grab handle; closed by ✕, the dimmed page or a swipe down past 70 px. **Edit** brings the
drawer below up from the bottom; its ✕ and Save come back to the preview ("Saved").

### The drawer (`tdSheet`)

"New to-do" or "Edit to-do", in To-do's orange (Save): **What** (placeholder "Dentist"), then **Notes** (round 45: notes
come right after the title), then dropdown rows (44 tall, every label above its field as What's, the row holding the
value and an up-down chevron, a pull-down menu with the chosen one ticked): **List** (Work, Personal; a change moves
the to-do) and **Type** for Work only (Meeting, Email, Task, Idea; Task by default).

- **Due date** (round 45: a to-do's date is its "Due date" everywhere), after Apple Reminders: "Due date" above one row
  reading "No date", "Tue, 24 Nov" or "Tue, 24 Nov, 8:00 pm". A tap opens a small panel under it: a **Date** switch (off is no date) with "Today" and "Tomorrow"
  pills over the date when on; then a **Time** switch (off is date only) with the time when on; Clear and Done. A time
  with no date takes today.
- **Notes:** "Notes", "Add details", a multi-line field of 1 to 4 lines, growing, right under What.

Save says "Saved to Work" for a new one, "Saved" for an edit; an empty What says "Say what it is." under it. Edit has
Delete, with "Deleted" and Undo. A tick says "Done" with Undo.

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
- **The week's tiles**: `--surface` tiles on the page (v70: no card), radius 12, 6 px apart, no lines. Tiles at least 88
  high, padding 9/7. The date 22/26 semibold in ink, the day under it 13/16 `--ink-3` ("Today" in To-do's ink); a
  count's number 15 semibold, its word 12/18, both `--ink-3` on the grey, both To-do's ink on the day picked; a tick 14
  px in a 24 px box, centred under the day. Today's badge 20 high, at least 20 wide, radius 10, 11 px semibold, at top
  −6 and right −6 of the tile, ringed 2 px in `--surface`. The template's small phone leaves the badge out. The day 12
  px under the tiles.
- **Glass buttons** (back, Claude, the gear): Expenses' glass; on the orange header, a frosted white (80%) with dark
  icons.
- **The day list** (and a set, in its place): its head at least 52 high, the weekday (or "Overdue" in `--c-over`, or
  "Upcoming") 17/22 medium and the date (or count) 14/18 `--ink-3`, 8 px apart; the chevron turns 180° open; the tree
  button 8 px beside it, 36 round, `--surface` (16% of To-do's orange over white while grouped, its icon in To-do's ink).
  Section names 14/18 medium `--ink-3`, 8 px over a later day's. The checklist's rows 2 px apart with no lines, at least
  58 high, 8/10 in and bleeding 10 px past the list's edges, radius 14, `--surface` while pressed: a 28 px round tick (a
  1.5 px ring in `--tick-ring`, filled in To-do's orange when done, its tick 16 px), 14 px to the title 17/22, the time
  15/20 `--ink-3` with no badge, the chevron 18 px in `--ink-3i` 8 px after it. A done title is `--ink-3`, struck
  through. The tree's list head 16/22 ("0/2 ·" `--ink-3`, the list's name semibold), 10 px under the rows above it; a
  type 13/18 `--ink-3`, 42 px in, 6 px over its rows. Nothing to show: the 112 × 84 picture over its words, centred,
  18/24 `--ink-3`. The month's list cards keep their rows: a 24 px tick in the same lighter ring, the type, the time
  badge.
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
