# The Expenses template: exact design and feel

The founder approved this flow, these components and this feel on 2026-11-03: "I like the EXACT FLOW design, user
experience, feel and components." **Build to it. Don't reinterpret it.**

- **The reference is [`poc.html`](./poc.html).** It is the working prototype (the "Templates" board), as approved on
  24 Nov 2026 (board v60): v70 of 16 Nov, then the board's rounds 36 to 44 (18 to 24 Nov). Those rounds gave Home its
  wordmark, the Messages widget and the Add an app tile; made each app's Settings the one place to add and change
  things, with stickers; and gave the capture card its stickers, Notifications its plain list, and the drawers their
  dropdowns, relative times and a Note field. It holds Expenses and To-do, as one Home pages through both after its
  apps page; To-do's design is [its own README](../todo-template/README.md). Open it in a browser and click through it.
  When this page and the prototype disagree, the prototype wins, except for the limits at the end of this page.
- **Its setup is version 66's model**, savings as an amount ("What's your saving plan?", RM 100 to RM 800 or your own),
  with its last screen, "Your numbers", redesigned and approved on 9 Nov. The phone draws "Your numbers" but still asks
  the savings as a share (10% to 40%) and works the amount from it, as the money engine's Plan keeps a share.
- **v60 is being built**: until its PRs merge, the phone draws v70, and where this page and the prototype disagree
  with the phone, v60 is the target. v70's lists and previews (Expenses and To-do revision 5: the calendar day's
  commitments as one card, a preview before every typed row's form) are in
  [`mobile.md`](../../architecture/mobile.md) "Lists and previews" and below.
- **Before v70 the phone drew v69** (Expenses revision 3, block catalogue 5: section 2 and 3 of
  [`template-foundation.md`](../../architecture/template-foundation.md)): its cyan from the header to the receipt, the
  pay month as a sentence on the app page and Home, the reasoning in two sentences, the chart's planned band to today's
  bar and the calendar in To-do's design. The status bar's words stay dark on the cyan header, as on To-do's orange.
- **Home's apps page and the notification rules** are revision 4 of both templates (no new cards): each template
  declares what's due and what to store as data, `notify` in its spec ([`notifications.md`](../../architecture/notifications.md)).
- **Terms** are in [`CONTEXT.md`](../../../CONTEXT.md). Use those words in code, copy and docs.
- **Implementing a screen?** Screenshot it beside the prototype and iterate until they match.

## How it should feel

These are the founder's rules, reached by rejecting what broke them.

1. **Screens, not explanations.** If a screen needs explaining, the screen is wrong. Nobody reads a handbook first.
2. **The system updates itself.** Salary arrives on its own. People correct and add; they don't maintain.
3. **It's forgiving, not strict.** Being late is normal. What happened can be recorded late; "system is too strict" was
   the complaint that shaped the model.
4. **Additions, not removals.** History stays. A wrong row the app added gets another row beside it.
5. **Keep it simple.** "Stop over complicating." Don't add a concept the founder didn't ask for. Refunds don't exist.
6. **One fact, once.** See `docs/design/design-system.md`. One exception: the calendar's rows repeat Salary breakdown's
   figures, because they are also the key to the calendar's marks.
7. **Details on tap.** A dotted underline means there's more. Keep labels short.
8. **Plain, consumer words, in sentence case.** "Add a spend", "Additional income", "Cut down to RM 21 a day to stay on
   track". Numbers are real and relatable: a salary, a Myvi loan, money to Mum.
9. **Smooth, native motion.** Things slide and ease; nothing jumps. Finger-following pagers, not re-rendered pages. A tap
   brings what it opened into view.
10. **Colour carries meaning.** Cyan is the app and its charts. On the calendar, the Salary breakdown bar and its key,
    green is money in, orange is commitments and yellow is spending. Grey is what hasn't happened yet: the forecast.
    Red appears only when she goes over a limit.

## The money model

- **Salary** repeats on its payday: the app adds its row to **Money in** by itself, using what last pay month's Salary
  rows and top-ups came to. No fixed figure is kept. Each source has its own row (Salary, Tutoring); only Salary starts a
  pay month.
- **Pay month** runs from one payday to the day before the next, whether or not money landed, and is named after the
  month it ends in (28 Jun to 27 Jul is July). Everything counts by it.
- **Plan** is only the savings share. It can't be backdated. **Facts can be late; intentions can't**: Money in and
  Commitments can start from a past date.
- **Late raise:** the rows stay, and each payday already passed gets a **Top-up** for the difference, on that row's date.
  A change slotted before a later one runs until the later one starts.
- **Rows the app added** are never edited or deleted, except moving their date with the calendar. Someone adds a one-off
  beside them, which may be negative (`Unpaid leave −RM 200`) and isn't carried forward. **Rows a person typed** can be
  corrected.
- **Stopping a Salary:** rows after the last payday stay and get a negative top-up. Pay months keep running on the old
  payday. Each row the app adds posts a line in Notifications.
- **Moving one month's start** affects that pay month only and moves its Salary row, not the amount. The next payday
  stays as set. Steps and Plan lookups use each row's natural scheduled date; a move only changes where it shows.
- **First month:** starts at once from her last payday. Only the share of free to spend for the days left counts, so
  "RM 33 a day" is true from the first morning.
- **Speech** only touches unlocked tables (Spending, Money in). **Claude** can change anything over MCP, within these
  rules, and each change posts a Notification and updates Last edited.

Worked figures for the sample: salary RM 3,300, commitments RM 2,030, keep 20% (RM 254), free to spend RM 1,016, RM 33 a
day over 31 days. RM 806 spent after 21 days leaves RM 210 over 10 days: **RM 21 left today**. Kept: Jul 330, Aug 210,
Sep 630, Oct 300.

## Flow

### Template page → setup → Home

1. **Template page:** title, "Storelah · New", a phone preview of Home, the Story, "Say it like this" phrases (“Nasi lemak
   8.50”, “Grab to the office, 14”, “Got 300 for tutoring last month”), then "Use this template".
2. **What's your salary?** Money field with a number pad, checked: at least RM 500, at most RM 100,000.
3. **When does it come in?** Day wheel, 1st to 31st plus "Last day"; a missing day falls on the month's last day.
4. **Your monthly commitments:** list, add row (What, RM, day), tally down to Left. Tapping a row sets Amount, On, Ends.
5. **How much of the RM 1,270 do you want to keep?** 10/20/30/40%, with a Keep and Spend bar. (The prototype asks
   "What's your saving plan?" in ringgit instead, v66's model.)
6. **Your numbers:** "Each month", one bar of Commitments | Savings | Spending under a light bracket line across the whole
   bar labelled "Salary RM 3,300", and under the bar a row each: a 10 px rounded square, the name, the amount (no
   Balance row). Then this pay month in words: "This November has **31 days**." (the month it ends in), small and grey
   "25th Oct – 24th Nov", and under a hairline "RM 1,016 to spend ÷ 31 days". Then "Your daily rate", **RM 33**, "a
   day", and "Start" at the foot.

### Home

- **Header:** the screen's title in Large Title (34/41 bold), its round buttons level with it, the same height on every
  page; no date line. On the apps page the title is the real wordmark (`public/brand/storelah-wordmark.svg`,
  lowercase, its "o" the logo sphere; never the "s" avatar), its lowercase letters at the Large Title's x-height on its
  baseline, scaled up 12% on that baseline (round 43); a light sphere takes a 1 px rim in the dark. An app's page shows
  its name ("Expenses") with ‹ › on the right.
- **Section titles** on Home ("Messages", "Apps") are 26/32, weight 500, in the second ink (`--ink-2`).
- **The apps page** (`appsGrid`), Home's first page and where it opens; a swipe right from the first app or ‹ reaches
  it, and the pager ends at the last app (no "+" page). The dots count it. One round "next" button beside the
  wordmark; no receipt.
  - **The panel:** the header and Messages sit on a light grey (`#f2f2f4`, dark `#1b1b1e`) with a 32 px rounded foot;
    the header's grey fades to the page's white as the pager slides to the first app and comes back as it returns.
  - **Messages** (the widget: `wBand`, `wFeed`, the sheet `SHEETS["w-list"]`): one feed from every template's items
    (below), the most urgent first. "Messages" with a "…" button on its right, which opens a sheet, "Show items from",
    a switch per app. Under it one white tile: a stacked-cards glyph in brand blue, "6 new messages" (17/22 semibold) and under it the
    newest item's title (15/20, ink-2, one line), a chevron. With nothing left it reads "All caught up".
  - **The Messages sheet** (a tap on the tile): "Messages", ✕, and Undo while there is something to undo. The items
    grouped by app, the app's name as the group's small title, each group one light grey card (`--surface-2`, radius
    16, rows split by a hairline; nothing paints a second grey). A row: a 24 px ring (1.5 px, `--ink-3i`) as Done,
    then only its status and time ("Overdue since 13 Nov" in red, "Due today, 8 pm", "Plan"), never the app's name
    again, then the title (17/22 semibold). A tap on the title opens the item in its app.
    - **Done** fills the ring in brand blue with the tick, then clears the row: "Done · Undo". On a to-do it also ticks
      it off in To-do: "Done, and ticked off in To-do · Undo", and Undo puts both back. Expenses' alerts only clear.
    - **Later**, with no button on the row: a left swipe shows a blue Later action under the row's end, and a long
      press does the same; each row also has an accessibility action "Later". It opens the Remind me menu ("10
      minutes", "30 minutes", "1 hour"), hiding the item that long: "Reminder in 1 hour · Undo".
    - When the last row clears, the sheet shows a bell and "You're all caught up.", and the tile reads "All caught up".
  - **What it holds, in order:** overdue to-dos ("Overdue since 13 Nov", late); then Expenses: today's spending at
    or past its limit ("You're over today's limit" / "RM 4 over today", late, or "You've hit today's limit"), at 75% or
    more ("Close to today's limit" / "RM 5 left today"), and a pay month running over plan ("RM 118 over plan so far"
    / "Now RM 21 a day"); then today's to-dos and commitments leaving today, or tomorrow's to-dos when today has
    neither. The count is the true number of items left.
  - **"Apps"**, then one card per app, two a row, 196 high, radius 24, in its palette: the darkest step the card and
    four quarter rings rippling in from the top-right (68/52/36/20, lightest at the corner). Expenses `#03045e #0077b6
    #00b4d8 #90e0ef #caf0f8`; To-do `#cc5803 #e2711d #ff9505 #ffb627 #ffc971` (with a 12% dark shade on the text side so
    its white words reach 4.5:1). Its line icon (22) and name (20/25), one figure (40/44) over its caption, and one
    button on a darker strip, one tap to its drawer: Expenses "RM 12" / "left today" (whole ringgit) and "Add a spend
    +"; To-do "5" / "this week" and "Add a to-do +". On a narrow phone the buttons drop their "+". A tap elsewhere
    opens the app.
  - **Add an app:** a wide grey tile, 88 high: the Fluent puzzle-piece sticker in the logo's blues, "Add an app" and
    "Pick a template", a chevron; with an odd number of apps it is the square beside the last card. It opens the
    **Templates** page: a back button, "Templates" (Large Title), "Ready-made apps. Pick one and start adding." (16/22,
    ink-3), one card per template in its palette (name 22/28, one line, "Added" when she has it), "More templates
    soon." A card opens its template page; back goes through the list to Home.
  - Motion stops under Reduce Motion; swipes become cross-fades.
- **One slide per app**, on a finger-following pager that snaps one page at a time and never redraws mid-swipe: its
  cards, its dots and an "Open ›" pill, and its receipt move together, so a swipe anywhere moves to the next app. Each
  slide is its own height, easing 250 ms. Expenses shows the pay month's sentence first ("This pay month [25 Oct – 24
  Nov] you've spent [RM 806]."; either chip opens the app page), then two cards: Today, then Daily spending.
- **Entries half** (`--paper`, `#00b4d8`): a torn receipt top of 28 by 10 px teeth drawn by a mask, full phone width.
  Its words are all white, as the founder chose, though white on cyan reads at 2.46:1.
  "Entries" 26/32 in white, count 18/24 with › going to Data. Rows 56 high, 16 inset: title 18/24, day only 15/20
  ("Yesterday", "Today", "Fri 13 Nov"), value on the right, no category and no time. A tap opens the row's preview
  (Drawers, below).
- **Floating bar:** a light glass pill holding Apps, the mic (a white disc with the wave glyph) and Notifications'
  bell. It's on Home, the app page and Notifications; never on setup, the template or Data. The bar's fade and the home
  indicator follow what's under them.
- **The capture card** floats above the mic while a capture is on its way (`.mic-job`): white, radius 26, padding 14
  top and bottom and 16 at the sides. A Fluent sticker leads for the stage it's on (an outbox while sending, a light
  bulb while understanding, an inbox while saving), then what was said and the percentage, the wave bar and its
  stages. Saved is a plain 22 px tick in the saved green (`#34C759`, stroke 2.5; `#30D158` dark) on the card's white,
  with no box; its words are `#248A3D`.

### Notifications

A light page (`nItems`): "Notifications" in Large Title with a round calendar button level with it, "Pick a day",
which opens a calendar sheet and scrolls to that day. Under it a Today | Coming up | Past pill switch, held under the
status bar. Then each day's heading (20/25 semibold) over one plain list, rows split by hairlines, no icon tiles or
dots: the app's name as text with when on the right (13/18, `--ink-3`; a relative time for what was sent, the item's
own time for what's coming), the title on one line (semibold), then what it means (red when late). A tap opens the
item in its app, its row washed for a moment in the app's colour. Every template adds its rows here through the
registry.

### The app page's header

From the top of the screen down through the switch, the app's page is one block of its Home card's palette (v70):
its darkest step (Expenses `#03045e`, To-do `#cc5803`) with the other four rippling in from the bar's top-right corner
as quarter rings (100/76/52/28, lightest at the corner): the status bar, the bar (back; Connect Claude and the gear for
Settings), the title in Large Title (34/41 bold, the buttons level with it) and "Overview | Data" as pills, all
white on it, the switch's track white 16% on the navy and black 18%
on the orange so its words read 4.5:1. Below the switch the page is the normal page. Scrolled, the bar keeps a glass of
the same colour with its rings. One rule for every app; each brings only its palette. The receipts keep their colours.

Every round button there (back, Claude, the gear) is one glass: a translucent fill, a blur of what is behind it, a
hairline highlight on its top edge. On the coloured header it is a frosted white (80%) with dark icons.

### Expenses → Overview (the pay month, then four cards; badge numbers are for review only)

**The pay month** sits above the cards, with no card of its own, as one sentence in To-do's summary type (`pmSum`):
"This cycle [25th Oct – 24th Nov] you've spent [RM 806]." The dates are a grey chip (`--surface-2`, `--ink`), short,
read out in full ("25th October to 24th November"), and open the start wheel, the field that moves this month's
start. The amount is a soft cyan chip with `--exp-ink` words. It fits one line on a 393 px phone. Other months:
"October's cycle [..] you spent [RM 1,150]." and "December's cycle is [..]." This cycle only, a line of its own under
it in the sentence's ink: "You're on track." while today's limit isn't below the plan's rate, else "RM 118 over plan so
far.", what was spent before today less what the days so far had at the plan's rate, in whole ringgit. There is no
title, ⓘ or ‹ › of its own. It is one pay month for the whole page: a swipe on Daily spending's chart or the calendar,
or the calendar's ‹ ›, moves the sentence and all four cards together, from the first pay month to 6 ahead, and clears
a picked day. On Home the sentence is this cycle's, and either chip opens the app page.

The amount opens the month's drawer: its name and dates, then rows with a small note each: **Money in** ("Salary and anything
extra", or "Expected on payday" ahead) behind the eye, **Commitments** ("Leave on their own dates"), **Spent** ("So far
this pay month", "In October", "Nothing yet") and **Saving planned** ("20% of what's left after commitments"). Under
them two tiles: "Planned a day" (RM 33, "Spread over 31 days") and "Now a day" (RM 21, "To stay on track"). A past
month's second tile is "Spent a day" ("On average"); a month ahead shows only "Planned a day".

**1. Today.** `RM 21` and "left today", or `RM 24` "over today" in red. No bar, no percentage.

**2. Daily spending.** Title with an info icon. `RM 21 ~~RM 33~~ a day`: today's Daily limit, with what was planned
struck through beside it only when the two round differently. The figure turns red once nothing is left. The icon
opens a drawer, "Why RM 21 a day", with the short reasoning in her numbers as two sentences in the summary's type, each
figure a soft cyan chip:

> Your balance after commitments is **RM 1,270** and you save **RM 254** of it, so you can spend **RM 1,016** this month,
> or **RM 33** a day.
> You've spent **RM 806** so far, so cut down to **RM 21** a day to stay on track.

The second follows her situation: "so you can spend RM 61 a day and stay on track"; "past it, so nothing is left until
payday"; with ", and today's RM 5 leaves RM 16" or ", and today's RM 45 puts you RM 24 over" after it, "before today"
in place of "so far". The first month says the first sentence alone, then "Today's RM 5 leaves RM 33." No formula.

Below, one column a day: "Spent each day since payday", "Spent each day in September", or "Forecast for December". A
soft line over a light area marks what was planned a day, behind the days up to today, ending square on the right edge
of today's bar (across the whole of a month passed). Days ahead have grey
forecast bars at what they may take (today's limit this month, the plan in a later one), and today's column draws its
forecast bar behind what was spent. "Actual" and "Forecast" sit under this month's chart, "Forecast" alone under a later
month's. Tips: `8 Nov / RM 38`; `15 Nov, today / Actual RM 0 / Forecast RM 21`; `20 Nov / Forecast RM 21 / To stay on
track`.

**3. Calendar**, in To-do's calendar design (`calHeadInner`, `calPage`). No title: its head is the date picked large
in `--exp-ink` (40/44 semibold), else today on the pay month under way, with "November 2026" under it; another pay
month shows its month's name, with the year under it. ‹ › of 32 px step the pay months, level with the large line. Then
the months on a pager, easing height. "Mon" to "Sun" in a soft bar of cyan (10% over the card's grey), then the grid,
Monday first, only this pay month's dates (the cells outside it stay empty), 7 even columns, 64 high, a small month name
above a pay month's first date and the 1st. Today is a 28 px circle in the app's cyan. Under the grid, the key: each
mark's sign with "Money in", "Commitments", "Spent".

Marks are filled rounded squares (rx 4 on 16) with a white stroke: green `+` Money in, orange `−` commitment, yellow `−`
spending, in the grid, the key and the amounts alike. With no date picked nothing sits under the key but an ended
commitment's quiet line in the first pay month after it ("SPayLater ended 31 Jan"), absent from then on. A moved month
says "Moved from 25 Oct. Kept in Oct and Nov changed."

Tapping a date that has come, or one with something on it:
- brings the foot of the calendar into view above the floating bar, smoothly;
- marks the date like a selected tab (white fill, hairline), and the head's large date follows it;
- shows its date alone, **14th November**, then white cards, 44 high, radius 12, for money in: `Salary ⊕ RM ▒▒▒ ⌄`,
  opening in place to its full details. Its commitments are **one card** after them (v70, the founder's of 16 Nov), as
  its spending is: a row each, its name and amount (`To Mum … RM 300`, "Expected" small beside one still to come), a
  tap opening its On, From and Until under it, then one line, "Total commitments" with the sign and the amount. One
  thing opens at a time across the day;
- lists every thing bought, one row each (its name, its category, its amount), with no fold; each row opens its own
  entry. Under them one line, "Total spent" with the sign and the amount. A date with nothing spent says "Nothing
  spent", or "Nothing spent yet" today.

**4. Salary breakdown.** It follows the pay month above, with no month header of its own. `RM ▒▒▒▒` with an eye
toggle: salary is hidden by default as a shimmering skeleton, and the eye also covers Money in on the calendar and in
the month's drawer. A stacked bar of Commitments (orange), Spent (yellow), Kept (blue), then its key. Commitments and
Spent have one-line tap details; Kept has its aim. Then a ring, "Spent on" in its centre, with categories and amounts
beside it in the same key rows. The ring stays blue, and each category keeps its shade.

There is no "Kept each month" card.

### Expenses → Data

Tabs Spending, Money in, 🔒 Commitments, 🔒 Plan, all four visible at 16/22. Tables are newest first, first column pinned,
rows 48, header row in a grey strip. Bottom bar: seamless search and one round button: "+" on Spending and Money in, a
pencil on the locked tables. Both go to the app's Settings (below); a save made from there comes back to Data, on that
table, with the new row highlighted.

| Table | Columns |
|---|---|
| Spending | What, Amount (RM), Category, Date |
| Money in | What, Amount (RM), Date, Added by |
| Commitments | What, Amount (RM), On, From, Until ("Ongoing") |
| Plan | From, Until, Keep |

Spending and Money in rows swipe left to delete, and tapping opens the row's preview, then its drawer (Drawers, below).
Rows the app added open read-only with "It was a different amount". Commitments and Plan rows open read-only with
"Change in Settings" and "Delete"; the first Plan row can't be deleted. Deleting says which months recount and offers
Undo. Ending a commitment isn't deleting it.

### Settings, the hub

The gear opens the app's Settings, the one place where things are added and numbers changed (the rule for every
template). "What's changed?" and "Change your numbers" are retired. Groups under small titles, iOS's grouped rows:

- **Add:** two tiles, each with its Fluent sticker in the app's tones and a chevron: **Spending** ("Food and
  transport", shopping bags) opens the add-spend drawer; **Additional income** ("A bonus or side job", a wrapped gift)
  opens its drawer on Money in: What, Amount, Date (today or earlier).
- **Your numbers:** **Monthly salary** as one wide tile (a briefcase, "RM 3,300"), then **Commitments** ("RM 2,030 a
  month", a house) and **Planned savings** ("RM 254 a month", a jar). Each opens its own step.
- **Connections:** Claude, "Connected" or "Not connected", opening the same sheet as the header's Claude button.
- **About:** Template version (1.0.0), Author (Storelah), Created, Storage used.
- **Delete app**, in red on a row of its own: an iOS alert, "Delete “Expenses”?", "This also deletes everything in it.",
  Cancel and Delete. The app leaves Home, its cards and its lines, with Undo for a moment.

A save returns to where it began: to Data with the row highlighted when it came from Data's "+" or pencil, else to the
tile it changed, with "Saved. Counts from 25 Nov".

Each step keeps its checks:

- **Monthly salary** lists each source and "Add other monthly pay". A source offers New amount, New payday (New day
  for other pay) and It stopped. A name that's already active is refused.
- **When does this start?** A tally compares against the value on the chosen date and moves with the wheel. The wheel
  reads "25 Oct · Last payday", "25 Nov · Next payday", other dates in full. It shows "Until 25 Sep, when RM 3,800 starts",
  "Kept in Sep and Oct changes too", and "Already RM 3,800 on this date" with Save disabled. Plan's wheel starts at next
  payday. An end-date-only change applies at once.

### Drawers

**A row's preview comes first** (v70 `viewSheet`, the same in every template; the founder's of 15 and 16 Nov, and of
25 Nov, round 45: "just show the values"): a typed spend or money-in row, opened from Home's receipt, the calendar
day's spending or Data, shows read only. A band in Expenses' palette (#03045e, the four lighter steps as rings from its
top-right corner) is the header only: a glass ✕, "Expenses" (17/22 semibold, white, centred) and a white Edit pill in
the navy. Under it the values with no labels: what it was on the left and how much on the right (22/28 bold:
`Chicken rice  RM 6.70`), then a spend's **Note** as plain words when it has one, then badges (`.tbadge`): a spend's
category and day ("Food", "Today"), money in's day ("Sun 30 Aug"), a commitment's "Day 1 each month", "From Mar 2026"
and "Ongoing". "Show more", on the right, opens "Last edited: 5 hr ago" (and money in's "Added by: You"), and stays
open while the sheet is. No "Saved in", and no labelled rows. **Edit** swaps the drawer in, in place; its ✕ and Save
come back to the preview, Delete closes it, and the dimmed background always closes it. While the row is on its way
the sheet holds the preview's shape, shimmering. Rows the app added and locked rows open as below, with no
preview.

Sheet over a scrim, radius 28 at the top. Save in `--paper`, its words by `readableOn`. Text fields have **no rings**: a
filled field that darkens while typing, a red ring only on error.

- **A choice is a dropdown row**, never a chip group: Category is one 44 tall row in the field's style, its label above
  it as every field's (round 45, founder: "How come category doesnt have label field?"), the row holding only the
  chosen value and an up-down chevron. A spend's form reads What, Amount, Note, Category: Note comes right after the
  name and amount, in forms and previews. A tap opens an iOS pull-down menu anchored to the row (the Remind
  me menu's style), the chosen one ticked. A field that takes several values keeps a tick on each and reads "Food,
  Transport" (or "3 chosen").
- **Note:** a multi-line field, "Note", "What was it for?", 1 to 4 lines, growing. The preview shows it under the main
  fields, its label over the words, only when it isn't empty.
- **Times nobody can edit read relative to now** (Added, Last edited, Saved): "Just now", "5 min ago", "2 hours ago",
  "Yesterday, 8:17 pm", "Fri, 8:17 pm" within 6 days, then "13 Nov, 8:17 pm", the year only when it isn't this one.
  Dates she can edit keep their plain form. A read-only "Last edited" field looks like the other fields in quieter text;
  it only moves when something really changes.

## Visual values

| Token | Light | Dark |
|---|---|---|
| Receipt, the app page's header, the dock's fade `--paper` | `#00b4d8` | `#00b4d8` |
| The header's bar, scrolled `--paper-glass` | `rgba(0, 180, 216, .9)` | same |
| Chart columns, Spent's planned zone, today's circle `--c-spent`, `--cal-accent` (`--b2`) | `#00b4d8` | `#00b4d8` |
| Kept `--b3` | `#48cae4` | `#48cae4` |
| Ring, by category `--b1` to `--b5` | `#03045e` `#00b4d8` `#48cae4` `#90e0ef` `#caf0f8` | `#caf0f8` `#00b4d8` `#48cae4` `#90e0ef` `#0077b6` |
| Cyan's words on a light tint (the amount's chip, the reasoning's chips, the calendar's large date) `--exp-ink` | `#0077b6` | `--b1` |
| "You're on track." and "RM 118 over plan so far." | `--ink` | `--ink` |
| Money in mark `--cal-in` | `#22a55a` | `#22a55a` |
| Commitments: mark, key and bar `--cal-commit` | `#e8590c` | `#e8590c` |
| Spending: mark, key and bar `--cal-spend` | `#e0a100` | `#e0a100` |
| Forecast bars `--fc` | `#d6d6db` | `#3e3e45` |
| Over `--c-over` | `#dc2626` | `#f87171` |
| Brand (setup CTA, wheel) | `#185aff` | `#185aff` |

The app's look is "Cyan" (#03045e, #0077b6, #00b4d8, #48cae4, #90e0ef, #caf0f8). The prototype's Colours switch and its
other three looks exist for testing; `poc.html` holds their values. Type is Geist. Selected states on the app page use
ink or a white fill, not brand blue.
Cards are `--surface`, radius 20, padding 14/16. Pagers are native scroll snap; a mouse drag steps one page.

## What the prototype can't show

- **The clock is fixed** at Sunday 15 Nov 2026, 9:41, so a row can't be watched landing.
- **Speech and Claude aren't simulated.**
- **Eight rare combinations misbehave in the prototype and must be right in the real build:**
  1. A raise from next payday followed by an earlier new day pays the old amount once. Plan has the same issue.
  2. In a first month, moving the start past a typed Money in row stops it counting.
  3. Removing a commitment before a later row of the same name brings it back at that later row.
  4. An end date can land before the start of a commitment row added or changed in the same edit.
  5. Removing a never-started Salary leaves its payday behind.
  6. Fixing a future Plan row after a new day can move it a month.
  7. New amount on a source that hasn't started shows RM 0 as the old figure and pays early.
  8. Moving Rent from the 1st to the 28th pays it twice in the pay month the change starts in: once on the 1st under the
     old row and again on the 28th. The build follows the rule: from that pay month on, only the new row counts.
