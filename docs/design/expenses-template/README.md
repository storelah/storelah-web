# The Expenses template: exact design and feel

The founder approved this flow, these components and this feel on 2026-11-03: "I like the EXACT FLOW design, user
experience, feel and components." **Build to it. Don't reinterpret it.**

- **The reference is [`poc.html`](./poc.html).** It is the working prototype (the "Templates" artifact): version 70,
  the founder's five comment rounds of 9 Nov 2026 on top of Expenses' v55 with v65's coloured header and glass buttons,
  and To-do's v68, then Home's apps page (rounds 6 and 7, and the founder's comments of 10 Nov), then the board's
  rounds 11 to 35 (10 to 16 Nov): Home's apps page with Up next and the app cards in their palettes, the Templates
  page, the capture card, To-do's checklist and the previews every template opens a row in, Expenses' calendar day and
  each app's header in its palette. It holds Expenses and
  To-do, as one Home pages through both after its apps page; To-do's design is
  [its own README](../todo-template/README.md). Open it in a browser and click through it. When this page and the
  prototype disagree, the prototype wins, except for the limits at the end of this page.
- **Its setup is version 66's model**, savings as an amount ("What's your saving plan?", RM 100 to RM 800 or your own),
  with its last screen, "Your numbers", redesigned and approved on 9 Nov. The phone draws "Your numbers" but still asks
  the savings as a share (10% to 40%) and works the amount from it, as the money engine's Plan keeps a share.
- **v70 is being built**: until its PRs merge, the phone draws v69 below, and where this page describes v69 and the
  prototype shows v70, v70 is the target. Its lists and previews (Expenses and To-do revision 5: the calendar day's
  commitments as one card, a preview before every typed row's form) are in
  [`mobile.md`](../../architecture/mobile.md) "Lists and previews" and below.
- **The phone draws v69** (Expenses revision 3, block catalogue 5: section 2 and 3 of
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
8. **Plain, consumer words.** "Change your numbers", "What's changed?", "Cut down to RM 21 a day to stay on track".
   Numbers are real and relatable: a salary, a Myvi loan, money to Mum.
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

- **Header:** logo sphere (the wordmark's "o", never the "s" avatar), app name 29/34, ‹ › on the right. Date below in
  lighter grey, 17/22.
- **The apps page** (`appsGrid`), Home's first page and where it opens; a swipe right from the first app or ‹ reaches
  it, and the pager ends at the last app (no "+" page). The dots count it. "storelah" where an app's name goes, and
  "‹ Home ›" in one white pill 38 high, ‹ greyed; no "Open" and no receipt. The date sits about 14 px under the name's
  baseline, and the header is the same height on every page.
  - **The panel:** the header and Up next sit on a light grey (`#f2f2f4`, dark `#1b1b1e`) with a 32 px rounded foot;
    the header's grey fades to the page's white as the pager slides to the first app and comes back as it returns.
  - **Up next:** what most needs doing now, one card at a time. A solid white card (dark `#26262b`), 1 px outline
    (`#e5e5e8`; white 14% dark), radius 26, no shadow. Top left the app's name (16/22, ink-2); top right the app's
    palette as five quarter rings (radii 55/44/33/22/11, darkest outermost) under an "i of n" pill (13/24 medium).
    The title 22/28 semibold, two lines at most; a badge under it when it's due (24 high, radius 8, `#f0f0f2`, 13/24
    medium; a late one keeps the grey, its words red at 4.5:1). Then grey buttons 48 high, radius 16, 18/24 medium: a
    to-do has "Done" (To-do's tick circle), "Remind me" and one ‹ › control (two 42 wide halves); an Expenses item has
    "Remind me" and ‹ ›. Done fills the circle in `#f76707` with a popping tick and strikes the title; 0.56 s later the
    to-do is ticked, the next card rises, and "Done · Undo" shows. Remind me opens a pull-down menu under it, "10
    minutes", "30 minutes", "1 hour" (no title), hiding the item that long with "Reminder in 30 minutes · Undo".
    Tapping the card's words opens its app.
  - **What it holds, in order:** overdue to-dos ("Overdue since 13 Nov", late); then Expenses: today's spending at
    or past its limit ("You're over today's limit" / "RM 4 over today", late, or "You've hit today's limit"), at 75% or
    more ("Close to today's limit" / "RM 5 left today"), and a pay month running over plan ("RM 118 over plan so far"
    / "Now RM 21 a day"); then today's to-dos and commitments leaving today, or tomorrow's to-dos when today has
    neither.
  - **The stack:** one or two cards under the one shown (12/26 in, 10/20 lower); the one directly under is a skeleton
    of a card with a soft shimmer, never a blank card. 18 under the stack always, so the panel never changes height.
    Dragging the card sideways moves it 1:1 with a slight tilt and shows the card beneath; past 60 px it flies off to
    the left and the next rises out of the stack; going back, it sinks in and the one before flies in from the left;
    short drags spring back. ‹ ›, Done and Remind me move it the same way. A drag on the card never pages Home.
  - **All clear:** "Today" / "You're clear for today." with a small picture of a list ticking itself on a soft blob,
    sparkles twinkling, on the right; a full card's height (196).
  - **"Apps"** (20/25 semibold), then one card per app, two a row, 196 high, radius 24, in its palette: the darkest
    step the card and four quarter rings rippling in from the top-right (68/52/36/20, lightest at the corner).
    Expenses `#03045e #0077b6 #00b4d8 #90e0ef #caf0f8`; To-do `#cc5803 #e2711d #ff9505 #ffb627 #ffc971` (with a 12%
    dark shade on the text side so its white words reach 4.5:1). Its line icon (22) and name (20/25), one figure
    (40/44) over its caption, and one action on a darker strip: Expenses "Add a spend +" opens the add-spend drawer;
    To-do a ring and the nearest day's first to-do, which ticks it, the figure counting that day ("4 due today", "1 due
    tomorrow", "1 due Tue 17"), else "Open list". A tap elsewhere opens the app.
  - **Add an app:** a soft grey card with a small moving picture (two app cards and a dashed "+" card on a blob,
    sparkles), opening the **Templates** page: a back button, "Templates" (32/38), "Ready-made apps. Pick one and start
    adding." (16/22, ink-3), one card per template in its palette (name 22/28, one line, "Added" when she has it),
    "More templates soon." A card opens its template page; back goes through the list to Home.
  - Pictures, the shimmer and the bobbing stop under Reduce Motion; the card's fly and tilt become a cross-fade.
- **One slide per app**, on a finger-following pager: its cards, its dots and "Open ›", and its receipt move together,
  so a swipe anywhere moves to the next app. Each slide is its own height, easing 250 ms. Expenses shows the pay month's
  sentence first (as on the app page, this cycle's; either chip opens the app page), then two cards: Today, then Daily
  spending.
- **Entries half** (`--paper`, `#00b4d8`): a torn receipt top of 28 by 10 px teeth drawn by a mask, full phone width.
  Its words are all white, as the founder chose, though white on cyan reads at 2.46:1.
  "Entries" 26/32 in white, count 18/24 with › going to Data. Rows 56 high, 16 inset: title 18/24, day only 15/20
  ("Yesterday", "Today", "Fri 13 Nov"), value on the right, no category and no time. A tap opens the row's preview
  (Drawers, below).
- **Floating bar:** dark pill with Apps and Notifications, and the mic. The mic is the logo sphere under liquid glass:
  bent at the rim by a lens, lit from the top left, darker towards its edge, a soft blue glow beneath, waves in a soft
  blue-white, no ring. It's on all three apps' Home, the app page and Notifications; never on setup, the template or Data.
  The bar's fade and the home indicator follow what's under them.

### The app page's header

From the top of the screen down through the switch, the app's page is one block of its Home card's palette (v70):
its darkest step (Expenses `#03045e`, To-do `#cc5803`) with the other four rippling in from the bar's top-right corner
as quarter rings (100/76/52/28, lightest at the corner): the status bar, the bar (back; Connect Claude and the gear for
Settings), the big title and "Overview | Data", all white on it, the switch's track white 16% on the navy and black 18%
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
rows 48, header row in a grey strip. Bottom bar: seamless search and a round add button, or "Change your numbers" on
locked tables.

| Table | Columns |
|---|---|
| Spending | What, Amount (RM), Category, Date |
| Money in | What, Amount (RM), Date, Added by |
| Commitments | What, Amount (RM), On, From, Until ("Ongoing") |
| Plan | From, Until, Keep |

Spending and Money in rows swipe left to delete, and tapping opens the row's preview, then its drawer (Drawers, below).
Rows the app added open read-only with "It was a different amount". Commitments and Plan rows open read-only with "Fix this row" and "Delete"; the first Plan row
can't be deleted. Deleting says which months recount and offers Undo. Ending a commitment isn't deleting it.

### Change your numbers → What's changed?

Four rows: **Extra money, just once** ("A side job, a bonus"), **Money every month** ("Salary RM 3,300"), **My
commitments** ("RM 2,030 a month"), **How much I keep** ("20% of what's left").

- **Extra money** opens the Add money in drawer on Money in: What, Amount, Date (today or earlier).
- **Money every month** lists each source and "Add another". A source offers New amount, New day, This stopped. A name
  that's already active is refused.
- **When does this start?** A tally compares against the value on the chosen date and moves with the wheel. The wheel
  reads "25 Oct · Last payday", "25 Nov · Next payday", other dates in full. It shows "Until 25 Sep, when RM 3,800 starts",
  "Kept in Sep and Oct changes too", and "Already RM 3,800 on this date" with Save disabled. Plan's wheel starts at next
  payday. An end-date-only change applies at once.

### Drawers

**A row's preview comes first** (v70 `viewSheet`, the same in every template; the founder's of 15 and 16 Nov): a typed
spend or money-in row, opened from Home's receipt, the calendar day's spending or Data, shows read only. A band in
Expenses' palette (#03045e, the four lighter steps as rings from its top-right corner) holds a glass ✕, a white Edit pill
in the navy, "Expenses", and what it was with how much after it (22/28 semibold, white: `Nasi lemak RM 8.50`). Under it
only what matters: a spend's **When** (its day at the time it was added, "Today, 1.23 pm") and **Category**; money in's
**Date**. "Show more" folds the rest (money in's **Added by**, **Saved in** "Expenses › Spending" or "Expenses › Money
in", **Last edited**), and stays open while the sheet is. **Edit** swaps the drawer in, in place; its ✕ and Save come
back to the preview, Delete closes it, and the dimmed background always closes it. While the row is on its way the sheet
holds the preview's shape, shimmering. Rows the app added and locked rows open as below, with no preview.

Sheet over a scrim, radius 28 at the top. Save and selected chips in `--paper`. Text fields have **no rings**: a filled
field that darkens while typing, a red ring only on error. A read-only "Last edited" field looks like the other fields in
quieter text (`14 Nov 2026, 1.23 pm`); it only moves when something really changes.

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
