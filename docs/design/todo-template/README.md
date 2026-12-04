# The To-do template: exact design and feel

The founder approved this design on 2026-11-06: "I AM VERY HAPPY WITH THE CURRENT STATE OF THE NEW TODO APP template."
and revised it over five comment rounds on 9 Nov 2026 (prototype v69). **Build to it. Don't reinterpret it.**

- **The reference is the To-do of [`poc.html`](../expenses-template/poc.html)**, the one prototype that holds both
  templates (the "Templates" board itself, **v111 of 2 Dec, byte for byte**, with its side panel and comments column,
  which are review tools and never built: v70, then the board's rounds 36 to 86 of 18 Nov to 2 Dec. Rounds 36 to 46 gave
  To-do Settings as its hub, dropdowns, a Reminders-style When, a Notes field, relative times and its poster on Home's
  Shelf. Rounds 47 to 67 gave it the week as one row of seven days, rows like the old Messages sheet's, a round Today
  back icon, "You're free today", Priority in place of Work's type, the month shaded by to-dos left with a day sheet,
  template cards as posters and the "Nothing planned" sticker. Rounds 68 to 74 gave it the white glass dock, the
  capture landing in its poster on Home, Recently added's search, the white disc for the day in focus on its shaded
  month and the profile button in Ask AI's place (Expenses' README, "Rounds 68 to 74"); the decisions of 30 Nov are in
  [Expenses' README](../expenses-template/README.md), "Decided on 30 Nov 2026"). Rounds 81 to 85 gave it the white
  preview card with Edit by voice and Edit at its foot, round value badges with "High priority" in grey, Notifications'
  bold dates on a 1 px line, and its badge on Recently added's rows (Expenses' README, "Rounds 75 to 85"). Open it in a browser and use
  the side panel's To-do jumps: Template (`td-template`), To-do (`td-app`), Data (`td-data`) and Empty
  (`td-empty`, To-do with no to-dos; "Start over" brings the sample back). Its code is the `td`-prefixed module:
  `TD_SEED`, `TD_SETS`, `tdInSet`, `tdSummary`, `tdSetList`, `tdWeekTiles`, `tdWeekLabel`, `tdDayList`,
  `tdWeekCard`, `tdMonthCard`, `tdMonthHead`, `tdMonthPage`, `tdCalSummary`, `tdCalCard`, `tdRecentList`, `tdRecentRow`,
  `tdAgo`, `tdDue`, `tdDataView`, `tdSettingsView`, `tdSheet`, `tdSave`, `tdAct` and `SCREENS.todoTpl`. When this page
  and the prototype disagree, the prototype wins.
- **The phone draws v110** (rounds 81 to 85 in PR #155, over v103 in #153 and round 80 in #154).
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
   rest of this week. The month's shading says how busy each day is.
5. **Details on tap.** A day in the week opens its list; a count in the summary opens its set; a row opens its drawer;
   ticking is one tap, with Undo.
6. **One fact, once.** A row's one badge is "High" when its priority is High; nothing else on a row is a badge.
7. **Colour carries meaning.** Orange is the app: its poster, its badge, the month's shading and the ticks. The day
   in focus is Storelah's soft blue, as in every template. Red is overdue. Green says the week is caught up.

## The lists

- **Two lists, Work and Personal**, each its own open table, in that order (`layout.lists`).
- **A to-do** is what (text), its day (`date`: today when none is said, and the server dates it today when the model
  leaves it out; none only when the drawer's "No date" leaves it so), its time (`time`, "HH:MM" wall-clock text, none
  until said), whether it's done, and its **priority**: Low, Normal (the default) or High (round 51, v71: it replaces
  Work's type, Meeting/Email/Task/Idea, which is gone). The capture prompt must pick the priority from what was said.
- **Moving a to-do between lists** keeps it, its priority and when it was added.
- **Only dated to-dos are on a day.** Said ones always are (today unless another day is said); one left undated in the
  drawer is on no tile, in no count and on no calendar date.
- **Counts are what's still to do**: not done, dated that day. Done ones stay in the day's list, ticked and struck
  through. A late one stays on its own date.
- **One To-do per account.** Once added, the template page's button says "Open To-do".

## Flow

### Template page → Home

1. **Template page** (`SCREENS.todoTpl`): "To-do", "Storelah · New", a phone preview of To-do's old Home, drawn still (the
   week, "Open ›", then Recently added, top five; what it shows now that Home is the Shelf is open, round 48), and on the Templates page its card is a poster in its own orange (round 51: larger rings, the name in a
   white chip, "5 to do this week", the one line and "✓ Added"), the Story, "Say it like this" (“Dentist Thursday 3pm”, “Email Aisyah the
   pricing deck by Friday”, “Urgent: send the invoice today”), then "Use this template".
2. **Use this template** makes the app as it is, with no setup, and lands on To-do's app page.

### Home

- **Home is the Shelf only** (round 48), as [Expenses' README](../expenses-template/README.md) says it (v93): the
  wordmark row with the profile button (round 72: it opens Settings, where Connected AIs connects an AI), a hairline,
  "You have 6 new reminders today", a poster per app and Recently added. There is no To-do Home page any more: a tap
  on the poster opens To-do's app page. A to-do spoken anywhere lands on the Shelf: the shelf glides to To-do's poster
  and the to-do's chip is tossed into it (round 69).
  - **To-do's poster** is its `poster` palette: `#ffb627` with `#3d1a00` words, rings `#cc5803`, `#e2711d`,
    `#ff9505` and `#ffa716`. On it the Dark name pill ("To-do", `#3d1a00` with `#fff`, round 67), the 36 px "+" disc that opens the
    New to-do drawer in one tap, and "5" / "this week" (how many are still to do this week).
  - **In Notifications,** To-do's cards carry its badge (`#ffb627` with `#3d1a00`, round 63): its reminders on their
    day (at their time, else 8 am) and an overdue one once a day at 9 am. Swipe left for Later and Done, with Undo
    (decided 30 Nov, not drawn on the board); Done also ticks the to-do off in To-do: "Done, and ticked off in To-do ·
    Undo", and Undo puts both back.
  - **In Home's Recently added,** a to-do's row is its title with when it's due on the right ("Due today, 8 pm", "Due
    20 Nov, 5 pm", "Overdue" alone in red; none when undated; "Done" once done), over "To-do · 10 minutes ago".
- **The floating bar** fades into the page's white.

### To-do → Overview

The band is Expenses' (its README, "The app page's header"), in To-do's palette: back, "To-do" at 28/34 and the "+"
that opens Settings and turns into ×, page dots, a sideways swipe to the next app, then "Overview | Data". The page
is white; cards have no fill, a hairline on top. Then the summary, the week and the month. The layout is the
template's: no column editing, no card removal or reorder.

**Settings** is To-do's hub, as Expenses' is: **Add**, two sticker tiles (brand blue, as every template's), **Work** ("Meetings and
tasks", a laptop) and **Personal** ("Errands and plans", a plant), each opening the New to-do drawer on that
list; **About** (Template version, Author, Created, Storage
used); and a red **Delete app** with its alert and Undo. No Connections group: connecting an AI is the account's
Settings (Connected AIs), which Home's profile button opens (round 72; round 48 had put it in Home's Ask AI).

**The summary** (`tdSummary`), first on the app page, plain on the page (not a card), with no full stop at its end
(round 52) and a hairline under it.

- **One sentence**: "You have **1 overdue item** and **4 due today**". With none due today, the second count is "**2
  due tomorrow**"; none tomorrow either, "**3 more this week**", the rest of this week after tomorrow. With nothing left
  this week, the sentence's second part is "You're all caught up this week" in green (`--c-left`): "You have **1
  overdue item** You're all caught up this week", or the green line alone with nothing overdue either. "item" for one
  overdue. Overdue is not done and dated before today. An undated to-do is in none of them. There is no line under it
  ("16 upcoming in all" is gone).
- **Each count is a soft button** in its colour: overdue red on a light red tint, the others To-do's orange ink on a
  light orange tint; nothing follows the last, not even a full stop. It never breaks across lines. A tap picks it (a stronger
  tint of its colour, no outline), shows its set open in the week's fold ("Overdue", "Today", "Tomorrow" or "This
  week") and scrolls the week's top to just under the bar; the picked one again goes back to the day. While its set is
  shown a count keeps its button, pressed, even once its last to-do is ticked ("no overdue items", "none due today",
  "none due tomorrow", "no more this week"). The numbers follow every tick. On Home a tap opens To-do's page with that
  set shown.
- **Nothing to show**: centred, "Start by creating your first to-do" when there are no to-dos at all, or "Nothing coming
  up" when all are done or undated; "Speak into the app" under it, and the speak button's wave in grey under that.

**1. The week** (`tdWeekCard`, `tdWeekTiles`; rounds 50, 52, 53, 54 and 62), on the app page and the template's
phone, on the page with no card of its own.

- **Header:** "This week" for this one (round 62), else its dates ("16 – 22 Nov", "26 Oct – 1 Nov"). On the right the
  week's ‹ › and, only while another date or week is picked, a **round Today back icon** (a turning arrow, round 53)
  that brings today back.
- **The week strip** is one row of seven days, Monday first (round 50): each its weekday over its date. The day in
  focus is the soft Storelah blue disc (`#e8efff` with a `#185aff` number; dark `#16234a` with `#6b97ff`, round 66).
  Today, while another day is picked, is a soft grey disc with a 600 number. Days not picked are in the secondary
  grey, with no dots under them (round 52). A swipe or the arrows change the week, two weeks back to four ahead.
- **The picked day's list** shows underneath, in the Messages sheet's rows (round 50): one line each, a 20 px ring,
  the title (400 16/22) and its time on the right; one list in time order, untimed to-dos last, with no Work and
  Personal headings. A done one is faded and struck through. A to-do with High priority shows a "High" badge (round
  51). A tap on the ring ticks it, with Undo; a tap on the row opens its preview.
- **An empty day** (round 54): "You're free today" (or "You're free tomorrow", "You're free"; a past day "Nothing was
  due"), with "Add a to-do", which opens a new to-do on that date.

**2. The month** (`tdMonthCard`), on the app page only, on the one calendar spec it shares with Expenses (round 61).

- **Header:** the month's name, "November" (round 62; 500 14/20), with 32 px ‹ ›. No big date. The month before to two
  ahead.
- **The grid:** cells 48 tall, 4 px gaps, radius 8. Weekdays "Mon" to "Sun" at 500 12/16 in `--ink-3`, no fill. Dates
  500 13/16. The dates of the months either side aren't shown.
- **Shading** (round 57, the founder's C): each day box is filled by how many to-dos are left on it, in five steps
  (`ld1` to `ld5` for 1, 2, 3, 4 and 5 or more), Radix orange 3, 5, 7, 9 and 11: `#ffefd6`, `#ffd19a`, `#f5ae73`,
  `#f76b15` and `#cc4e00` (dark 5, 7, 8, 9 and 11). No border, the date centred. Under the grid the key "To-dos 1 2 3 4 5+".
- **Date marks** as Expenses' calendar: the day in focus is the soft Storelah blue disc, today while another is picked
  a soft grey disc with a 600 number. Never borders or rings.
- **A tapped date opens its day sheet** (`SHEETS["td-day"]`, rounds 49 and 50): the weekday ("Today" for today), the
  date alone under it, then its to-dos in the week's rows, in time order. A preview opened from it closes back to it.
  "Nothing planned" with our own flat sticker (a calendar page and a cup of coffee, round 51) when the date has none.

### To-do → Data

Tabs Work and Personal, each with its count. Columns: What, Priority, Due date, Done, on both lists. A table shows 10
rows, then 10 more each time its end scrolls into view, with bones while they come (round 54). Due date is
the day with its time ("15 Nov, 8 pm"); Done is a tick. Open ones first, then by day and time, undated last. The
bottom bar: "Search Work" (or Personal) and a round "+" that goes to Settings; a to-do saved from there comes back to
Data, on the list it went to, the new row highlighted ("Saved to Work"). A row opens its preview. "No matches"
or "Nothing here yet" when empty.

### The preview (`tdView`, `viewSheet`)

A tap on a to-do, wherever it is (the week, a set, the month, Recently added, Data), opens it read only first, in the
same design as every template's rows (the founder, 15 and 16 Nov; round 45, 25 Nov: "just show the values"). Since
round 81 it is a white card with no band: its top row holds To-do's badge and Close (an xmark on a 32 px grey square),
and stays in view as the card scrolls. Under it the values with no labels: the tick and the title (22/28 bold; the tick
ticks it, the title struck through, the tick popping), then the **Notes** as plain words when it has any, then badges
(24 px round grey pills, round 82): the due date ("Due today, 8 pm"; "Overdue since 13 Nov" in red words), the list
("Work") and the priority ("High priority" and so on, all grey). "View info" (round 83), on the right, opens "Added: 2
hours ago" and "Last edited: …" and reads "Hide info"; it stays open while the sheet is. At the card's foot, two equal
grey buttons: **Edit by voice** (blue, "Send", while it records) and **Edit**.

**The preview floats** (round 46b), as every template's does ([Expenses' README](../expenses-template/README.md),
Drawers): a card that grows out of the tapped row and settles 43 px above the screen's middle, 16 px in from the
sides, radius 20, with no ring and no grab handle; closed by ✕, the dimmed page or a swipe down past 70 px. **Edit
happens in place** (rounds 47, 48 and 81), and nothing moves: the top row keeps the badge alone, where it was, the
values turn into fields in the card's own layout, with a Priority picker, Delete in red sits just above the foot, and
the foot reads **Cancel** and **Done** (blue) where Edit by voice and Edit were. Adding a to-do stays the drawer below.

### The drawer (`tdSheet`)

"New to-do" or "Edit to-do", in To-do's orange (Save): **What** (placeholder "Dentist"), then **Notes** (round 45: notes
come right after the title), then dropdown rows (44 tall, every label above its field as What's, the row holding the
value and an up-down chevron, a pull-down menu with the chosen one ticked): **List** (Work, Personal; a change moves
the to-do) and **Priority** (Low, Normal, High; Normal by default).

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

- **The summary**: the design system's Heading, 17/24 (round 89: the founder found 22 "way too large and bolded"), its
  words 400 and its counts 600; its words and buttons wrap as one row, 6 px apart across and down, so a wrapped button
  starts at the text's left edge; 4 px above and below it, 20 px above the week card. A button 26 high, radius 8,
  padding 0 7; Overdue's count in `--c-over-ink`; the picked one underlined. Nothing to show: 20/26 semibold, "Speak
  into the app" 16/22 `--ink-3` 4 px under it, the 28 px wave in `--ink-3i` 12 px under that.
- **The week strip, the rows and the month** follow the type, weight, grey and shape rules of
  `docs/design/design-system.md`, "Templates on the phone (board rounds 47 to 67)": row titles 400 16/22, times and
  notes 14/20, the "High" badge a 20 px pill (500 12/16, padding 2/8), the ring 20 px, day-sheet cards radius 12, the
  calendar spec (48 px cells, 4 px gaps, radius 8, weekdays 500 12/16 `--ink-3`, dates 500 13/16).
- **Month shading** `ld1` to `ld5`: `#ffefd6 #ffd19a #f5ae73 #f76b15 #cc4e00` (Radix orange 3, 5, 7, 9, 11; dark 5,
  7, 8, 9, 11), with the key "To-dos 1 2 3 4 5+".
- **Glass buttons** (back, the "+"): Expenses' glass.
- **Recently added** rows are Home's (Expenses' README, Home).
- The table above is v70's; the Work and Personal badge tokens and Today's badge went with the month's badges and the
  week's tiles.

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
| A to-do said with no priority | Normal; the capture prompt must pick Low, Normal or High from what was said |
| Hiding an app's reminders | "Show items from" has no way in now that the Messages sheet can't be reached |
| Page titles | 700, as on the board: the phone embeds Geist Bold for them since v102 (`FONTS.bold`) |

## Don't build

Leftovers in the prototype from earlier rounds: the Work and Personal toggle over Recently added (`.useg`, `.uhead`),
its day groups (`.tsum`), "late" sections (`.tsec.late`), a list tag on rows (`.tag`, `tdRow`'s `withList`), the day
tint (`--day-tint`), the plain time (`.tm`), the Messages sheet (`SHEETS["w-list"]`, unreachable since round 63), and
the review tools: the side panel (Colours, Badges, Component numbers, Start over) and the comments column.
