# The Expenses template: exact design and feel

The founder approved this flow, these components and this feel on 2026-11-03: "I like the EXACT FLOW design, user
experience, feel and components." **Build to it. Don't reinterpret it.**

- **The reference is [`poc.html`](./poc.html).** It is the "Templates" board itself, **v111 of 2 Dec 2026, byte for
  byte**: v70 of 16 Nov, then the board's rounds 36 to 86 (18 Nov to 2 Dec). Earlier copies here (v60, v64) were cut down
  to a standalone page; this one keeps the board's side panel (Colours, Badges, Component numbers, Start over) and its
  comments column. Both are **review tools and are never built**. The page still works on its own: with no
  `window.claude`, the comment store does nothing. It holds Expenses and To-do; To-do's design is
  [its own README](../todo-template/README.md). Open it in a browser and click through it. When this page and the
  prototype disagree, the prototype wins, except for the limits at the end of this page and the decisions below that
  the board doesn't draw.
- **What rounds 47 to 67 changed** (26 to 30 Nov): Home is the Shelf alone (no app Home pages), with an Ask AI pill
  and a "You have 6 new reminders today" line; Notifications are reminders only, Today and Coming up, as a timeline of
  cards; the app page is one band with a "+" for Settings and swipes sideways between apps; previews edit in place;
  Expenses lost its Today card and gained a Heatmap | Activity calendar whose day opens a sheet; every amount shows its
  currency; one calm type, weight, stroke, grey and shape system (`docs/design/design-system.md`, "Templates on the
  phone (board rounds 47 to 67)").
- **Its setup is version 66's model**, savings as an amount ("What's your saving plan?", RM 100 to RM 800 or your own),
  with its last screen, "Your numbers", redesigned and approved on 9 Nov. The phone draws "Your numbers" but still asks
  the savings as a share (10% to 40%) and works the amount from it, as the money engine's Plan keeps a share.
- **The phone draws v110** (rounds 81 to 85 in PR #155, over v103 in #153 and round 80 in #154; the v88 port was PRs
  #143 to #149). Before v88 the phone drew v64
  (rounds 36 to 46) and, before that, v70. v70's lists and previews (Expenses and To-do revision 5: the calendar day's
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

## Decided on 30 Nov 2026

The founder's picks of the night v88 was made. They hold over anything older on this page or in the round notes.

1. **Home card name pills are Dark** (round 67): each poster's own `chip` with `chipInk` words. Expenses `#03045e`
   with `#fff`, To-do `#3d1a00` with `#fff`.
2. **Notifications badges are in the app's own colour** (round 63): Expenses `#0077b6` with `#fff` (4.87:1), To-do
   `#ffb627` with `#3d1a00` (8.89:1), the same in the dark.
3. **The day in focus is the soft Storelah blue disc** (round 66): brand tint fill `#e8efff` with a `#185aff` number;
   dark `#16234a` with `#6b97ff`.
4. **The Expenses calendar opens on Heatmap**, under a switch that reads "Heatmap | Activity" (round 63).
5. **Currency is set in onboarding** (round 64): the salary step's Currency row, MYR ("RM") by default.
6. **Notifications cards get swipe-left Later and Done, with Undo.** This is **not drawn on the board**. Build it
   with the app's existing swipe row pattern, the one the old Messages sheet used: a left swipe shows Later and Done
   under the card's end (Later opens the Remind me menu, "10 minutes", "30 minutes", "1 hour"; Done clears it, and on
   a to-do also ticks it off in To-do), each with an accessibility action of the same name and a toast with Undo
   ("Reminder in 1 hour · Undo", "Done, and ticked off in To-do · Undo").
7. **"You have N new reminders today" opens Notifications on Today** (round 63).

## Rounds 68 to 74 (30 Nov)

The founder approved board v92 (rounds 68 to 71) the same day and asked for it in code; round 72 (v93) put the profile
button in Ask AI's place. What they decided, as the phone draws it:

1. **The dock** (rounds 68 and 71, the founder's concept after iOS 26 Maps): a capsule 140 × 64 holding Apps and
   Notifications (icons only, the current one filled in ink, the other a grey outline) and, 12 px to its right, a
   separate 64 px round mic button, both fully round (no more 24 px corners). The mic is Phosphor's Microphone (Regular,
   24, 1.5) in brand blue; recording or held, the circle fills brand blue with the white stop square (after a tap) or
   the white microphone (held). Material: React Bits' Glass Surface with a white frost of .6, so each piece reads as a
   **white round button with a glass rim**. The phone can't run the board's SVG refraction: it draws Liquid Glass
   tinted white .6 where it has it, else the blur under the white frost, solid white under Reduce Transparency, with
   Glass Surface's inner edge and three soft shadows over each.
2. **The capture card** (rounds 68 and 69) keeps the gamified wave bar. What was said is 400 17/22 (not bold); the
   percentage 600 17/22 in brand blue, tabular; the stage words 13/18 (done 500 ink, working 600 brand blue, later
   `--ink-3`). Padding 16 16 12, corner 24. Each checkpoint, once reached, shows its stage's own mark in white:
   Sending an arrow up, Understanding three dots, the last one a tick (Phosphor Regular, 1.25 px at a 12 px box). No
   stickers.
3. **A capture lands on Home** (round 69; founder: "add animation of the item been dropped into the app, after
   speaking. It should scroll to the app and add it into the app above. Hence going to the app's data section, is the
   wrong UX"). Once its app is decided, Home comes forward to the Shelf (from an app page or Notifications too), at its
   top, and the shelf glides to that app's poster. Once saved, a chip with the entry's title lifts off the card and is
   tossed on an arc into the poster; the poster bounces (1.04 at 40% of 420 ms), its figure moves on, and the new row
   leads Recently added with the new-row wash. No toast. Reduce Motion: no flight or bounce; the card fades and the row
   is washed.
4. **Recently added has a search** (rounds 69 and 70): a 36 px round search button ends the heading row (`--surface`,
   a 20 px magnifier at 1.25 in ink; an ink disc with a page-colour icon while open). It drops a search field down
   under the heading (44 tall, 12 corners, `--surface`, 17/22, "Search", a clear button), which filters every row by
   its title, value and app, shows every match with no paging, and says "No results for “…”". Tapped again it folds up
   and clears.
5. **Notifications' today** (round 70) is a white disc with a soft shadow (0 1 2 and 0 2 8 of `rgba(17,17,26,.08/.10)`),
   its number `#185aff` 600. Calendars and a picked day keep the soft blue disc.
6. **Shaded calendar cells** (round 68: Expenses' Heatmap, To-do's month): the day in focus is a white (page-colour)
   disc with a `#185aff` 600 number, so two blues never sit on each other; today, while another day is picked, has no
   disc there, its number 600 in the step's own colour. Unshaded cells keep the soft disc.
7. **The Templates page** (round 68): the back button and "Templates" (28/34, -0.56) on one 44 px row, the line under
   it in 14/20 `--ink-3` from the title's left edge, 20 px to the first poster. The templates are posters in Home's
   poster type: the name on a white chip (500 12/16), an example figure (600 51) over its label (600 16/22), the line
   (500 14/20) and "Added", 16 px padding, the height from the content.
8. **Ask AI's words** were 500 in round 71; round 72 then replaced Ask AI with **the profile button** (the person's
   picture or initial in a 44 px circle on `--surface`), which opens Settings, where Connected AIs connects an AI.
9. **Back returns to where an app page was opened from** (round 74, v95; founder: "After clicking on this, it leads to
   the app itself, but when clicking back on the app, it immediately goes to home, fix this behaviour"): opened from a
   Notifications card, back goes to Notifications on its tab and scroll; opened from Home, back goes to that app's
   poster.

**A proposal, not yet approved (round 73, v94):** `poc.html` also has the capture asking instead of refusing. A capture
that reads as a change ("Change my rent to 900") or fits no app stops after Understanding and asks one question ("Change
Rent to RM 900?" with Change Rent / Add as new; "Where should this go?" with one button per app), the words kept and
editable. The side panel's "What the mic hears" switches the demo. It waits for the founder's go and is not in the app:
the phone still ends those captures with the server's refusal.

## Rounds 75 to 85 (30 Nov to 2 Dec)

Rounds 75 to 79 (v97 to v103) are in #153 and round 80 (v104) in #154. Rounds 81 to 85 (v105 to v110), as the phone
draws them since #155, Expenses revision 11:

1. **The Overview's order** (round 81): the pay month sentence, then **Spending breakdown**, Calendar, Salary breakdown
   and **Daily spending last**.
2. **Salary breakdown is three parts** (rounds 81 and 82; founder: "Keep things simple"): **Commitments**, **To spend**
   and **To save**. To spend is what's spent plus what's still free, and opens (closed at first) to **Already spent**
   and **Remaining free to spend**. The bar shows To spend as one part; opened, that part splits into two blues,
   Already spent in the deep blue (#0077b6, dark #90e0ef) and Remaining in To spend's own. Spent is one colour here:
   the categories are Spending breakdown's. A finished month keeps Spent and Kept or Overspent, "Plan was" under it.
3. **The Heatmap** (round 85, after four tries): under 33% #caf0f8, 33–66% #90e0ef (the day's number in ink), 66–100%
   #0077b6 and over the plan #dc2626 (white numbers, 600). Dark: #90e0ef, #00b4d8, #0077b6, #dc2626.
4. **Home's poster** says what was spent today: "RM 9.50 spent today" (round 84), never what's left.
5. **The preview** is a white card (round 81): the app's badge and Close on top; the name and amount, the note, round
   value badges and "View info" on the right; at its foot two of the app's grey buttons, **Edit by voice** and **Edit**,
   which read **Cancel** and a blue **Done** while editing in place. Recording, Edit by voice turns blue and reads
   "Send".
6. **Notifications' dates** follow the founder's reference (round 81): the weekday small and grey over the date in
   bold, a 1 px line that ends on a small dot (round 83). The day in focus sits on a white tile with a soft shadow, in
   dark mode too, its number in ink; today's weekday is red `#dc2626` and 600, a picked later day's grey (round 87,
   after Apple Calendar's icon).
7. **The app badge** is Radix's size 2 (24 tall, 4 corners) everywhere, and leads Recently added's second line (round
   83). **The dock** is drawn as the phone draws it, its mic in the dock's ink.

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
8. **Plain, consumer words, in sentence case.** "Add a spend", "Additional income", "Cut down to RM 22 a day to stay on
   track". Numbers are real and relatable: a salary, a Myvi loan, money to Mum.
9. **Smooth, native motion.** Things slide and ease; nothing jumps. Finger-following pagers, not re-rendered pages. A tap
   brings what it opened into view.
10. **Colour carries meaning.** Cyan is the app and its charts. On the calendar's Activity, the Salary breakdown bar
    and its key, green is money in, slate is commitments and the chart's blue is spending (round 57, the founder's C).
    The Heatmap uses the app's own cyans. Grey is what hasn't happened yet: the forecast. Red appears only when she
    goes over a limit.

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
day over 31 days. RM 796.50 spent before today leaves RM 219.50 over 10 days, RM 21.95 a day; RM 9.50 spent today (Teh
tarik and Chicken rice) leaves **RM 12.45**, and RM 806 in all. Kept: Jul 330, Aug 210, Sep 630, Oct 300.

## Flow

### Template page → setup → Home

1. **Template page:** title, "Storelah · New", a phone preview of Home, the Story, "Say it like this" phrases (“Nasi lemak
   8.50”, “Grab to the office, 14”, “Got 300 for tutoring last month”), then "Use this template".
2. **What's your salary?** Money field with a number pad, checked: at least RM 500, at most RM 100,000. Under it a
   quiet row, **Currency · RM · Malaysian ringgit** (round 64, decided 30 Nov), opens a pick list: RM (the default,
   MYR), S$, $, Rp, ฿, ₱. From then on every amount in the app shows the currency picked, and Settings' About shows
   it. There is no conversion and no number localisation.
3. **When does it come in?** Day wheel, 1st to 31st plus "Last day"; a missing day falls on the month's last day.
4. **Your monthly commitments:** list, add row (What, RM, day), tally down to Left. Tapping a row sets Amount, On, Ends.
5. **How much of the RM 1,270 do you want to keep?** 10/20/30/40%, with a Keep and Spend bar. (The prototype asks
   "What's your saving plan?" in ringgit instead, v66's model.)
6. **Your numbers:** "Each month", one bar of Commitments | Savings | Spending under a light bracket line across the whole
   bar labelled "Salary RM 3,300", and under the bar a row each: a 10 px rounded square, the name, the amount (no
   Balance row). Then this pay month in words: "This November has **31 days**." (the month it ends in), small and grey
   "25 Oct – 24 Nov", and under a hairline "RM 1,016 to spend ÷ 31 days". Then "Your daily rate", **RM 33**, "a
   day", and "Start" at the foot.

### Home

Home is **the Shelf** and nothing else (`appsGrid`; round 48: "a poster opens the app's real page", so there are no
app Home pages any more). One white page (`#fff`, dark `#121214`) in a 20 px gutter. Top to bottom: the wordmark row,
a hairline, the reminders line, the shelf of posters and its dots, then Recently added. The dock stays over its foot.

- **The wordmark row** (rounds 48, 49 and 72): the real wordmark (`public/brand/storelah-wordmark.svg`, lowercase, its
  "o" the logo sphere; never the "s" avatar) on the left, sized as before (round 43). On the right, **the profile
  button** (round 72, in Ask AI's place): the person's picture, else their initial, in a 44 px circle on `--surface`.
  It opens Settings, where Connected AIs connects an AI (Claude, ChatGPT and other AI apps by link). storelah has no
  chat of its own: people ask the AI they already use. No app page has a Claude button now.
- **A hairline** across the gutters under the row, 16 px above and below it (rounds 49 and 50).
- **The reminders line** (`wBand`; rounds 47, 52 and 64): "You have **6 new reminders** today" at 22/28. "You have"
  is 400 in the ink. The link words "6 new reminders" are 600 `#0b3fc4` with a 2 px underline at offset 4. "today" is
  400 in the ink. 8 px between the words. No pill and no chevron; the line keeps a 44 px tap area. With nothing left
  it reads "All caught up" in `--ink-2`. A tap opens **Notifications on Today** (round 63), and the count is exactly
  what Notifications' Today lists (`wFeed()`, round 62), Expenses' reminders included.
- **The shelf** (`.shelf`, `.poster`): one poster per app in a sideways snap row, 12 px apart, the next peeking in. A
  poster is **209 × 297, radius 20, padding 16** (rounds 53 and 54), in its template's poster palette (`poster` in
  `TEMPLATES`; Expenses `#0077b6` with white words, To-do `#ffb627` with `#3d1a00`, rings as before). **A tap anywhere
  on it opens the app** (round 47: there is no Open button).
  - **The name pill** (round 67, Dark): 20 tall, 500 12/16, the poster's `chip` fill with `chipInk` words: Expenses
    `#03045e` with `#fff`, To-do `#3d1a00` with `#fff`.
  - **The "+"** (rounds 59 and 60): a 36 px disc in the poster's chip colour, top right, its centre 34 px from the
    top, level with the name pill. It opens the app's add drawer over Home ("Add a spend", "Add a to-do").
  - **The figure** 600 51/45.9 at −2.04 letter spacing (34 when it is longer than 6 characters), on the bottom
    padding, over its **label** at 600 16/22: "RM 9.50" / "spent today" (round 84: what was spent today, with its
    sen), "5" / "this week".
  - **The last tile is "Templates"** (rounds 62 and 63): 163 × 297, `--surface` fill, "Templates" over "Ready-made
    apps" and a 36 px chevron disc (`--surface-2`). It opens the Templates page. It replaces "Add an app".
  - **Dots:** one per poster, 6 px, the one in view 16 px wide; only with two apps or more.
- **Recently added** (`recentHome`, `.rr`; rounds 52, 53 and 61): a plain heading, 600 22/28, with no count and no
  chevron. Rows have **no badge**: line 1 is the title (400 16/22) with the value right-aligned (14/20, `--ink-2`;
  "RM 9.50", "Due today, 8 pm"); line 2 is the app and how long ago, "To-do · 10 minutes ago", 14/20 in `--ink-3`
  ("N minutes/hours ago", "Yesterday", "N days ago", then the date past 7 days).
  - Six rows, then six more each time the end scrolls into view, with bones while they come. No "see all" sheet.
  - **Search** (rounds 69 and 70): a 36 px round button ends the heading row and drops a search field under it; see
    "Rounds 68 to 74" above.
  - "Overdue" alone, in red. Days are plain numbers ("20 Nov", no ordinals).
  - A tap opens the entry's preview (Drawers, below).
- Motion stops under Reduce Motion.
- **The navbar** (rounds 58, 68 and 71): a white glass capsule of Home and Notifications, and beside it the round mic
  button with the blue microphone. The selected tab is a filled ink icon. It's on Home, the app page and
  Notifications; never on setup, the template or Data.
- **The capture card** floats above the mic while a capture is on its way (`.mic-job`; rounds 68 and 69): white, what
  was said (400) and the blue percentage, the wave bar with a checkpoint per stage, each showing its stage's white mark
  once reached, and the stage words under them. Saved, it turns green, and on Home its chip is tossed into the app's
  poster.

### Notifications

Reminders only (round 57): a to-do on its day (at its time, else 8 am), an overdue to-do once a day at 9 am, a
commitment on its due day, and Expenses' day and pay month as Home counts them. "Notifications" in Large Title with a
round calendar button level with it ("Pick a day"), then two tabs, **Today | Coming up** (no Past tab), held under the
status bar.

- **Today** is item for item Home's feed (`wFeed()`, round 62), Expenses included, so its count and Home's line always
  match. **Coming up** looks 14 days ahead.
- **A timeline per date** (round 61): the date's node is its weekday in caps (500 12/16, +0.5 tracking, `--ink-3`)
  over a 32 px day circle (`--surface`, 600 14/20). **Today** is a white disc lifted by a soft shadow, its number
  `#185aff` 600 (round 70); a picked day on Coming up is the soft Storelah blue disc: `#e8efff` with a `#185aff`
  number; dark `#16234a` with `#6b97ff` (round 66). Each date owns a 2 px `--line` segment that
  starts 4 px under its circle and ends level with the date's last card. A month row ("December") sits where the month
  changes.
- **Cards** (round 61): `--surface`, radius 16, padding 16, 8 px apart, 24 px between dates.
  - **Line 1:** the app badge in the app's colour (round 63: Expenses `#0077b6` with `#fff`, To-do `#ffb627` with
    `#3d1a00`), and on the right the time, "Overdue" or the amount.
  - **Line 2:** the title, 400 16/22.
  - **Line 3:** the note, 14/20 in `--ink-3`, only when there is one.
  - A tap opens the item in its app.
  - **Swipe left for Later and Done, with Undo** (decided 30 Nov, not on the board): see "Decided on 30 Nov 2026"
    above.
- **Pick a day** (`SHEETS["n-date"]`): a calendar sheet; a date picked becomes the day in focus and the list scrolls to
  it.
- **Empty states:** "No reminders today" (Today), "Nothing coming up" (Coming up), each in the middle of the room
  between the filter and the dock (round 87), "Nothing on Tue 2 Dec" (a picked day with nothing on it). No buttons
  (round 88: the mic adds).
- Every template adds its reminders here through the registry (`notify` in its spec).

### The app page's header

The band (rounds 48, 50, 53 and 58) is one row in the app's palette: back, the app's name at 28/34, and a **"+"** in
place of the gear. The "+" opens the app's Settings hub and turns into × while it is open. Under the name, **page
dots**, one per app in the shelf's order. **Swiping sideways goes to the next app**, landing on the same tab; the
first app page opened shows the hint "Swipe for To-do" for a moment. Back goes Home, onto that app's poster. There's
no paging inside the hub or from things that scroll sideways. Under the band, the **Overview | Data** switch.

The pages are white (round 53): cards have no fill or corners, only a hairline on top.

Every round button there (back, the "+") is one glass: a translucent fill, a blur of what is behind it, a hairline
highlight on its top edge.

### Expenses → Overview (the pay month, then three cards; badge numbers are for review only)

**The pay month** sits above the cards, with no card of its own, as one sentence in To-do's summary type (`pmSum`):
"This pay month [25 Oct – 24 Nov] you've spent [RM 806]", with no full stop after it (round 52: no summary
sentence ends with one). Days are plain numbers, no ordinals. The dates are a grey chip (`--surface`, `--ink`),
short, read out in full ("25 October to 24 November"), and open the start wheel, the field that moves this month's
start. The amount is a grey chip too (`--surface`), its words in `--exp-ink`. On a 393 px phone it wraps after the dates; a chip never breaks.
Other months, with no full stops either: "October's pay month [..] you spent [RM 1,150]" and "December's pay month is
[..]". This pay month only, a line of its own under it in the sentence's ink: "You're on track" while today's
limit isn't below the plan's rate, else "RM 108 over plan so far" (the board's 15 Nov clock), what was spent before today less what the days so
far had at the plan's rate, in whole ringgit. There is no title, ⓘ or ‹ › of its own. It is one pay month for the
whole page: a swipe on Daily spending's chart or the calendar, or the calendar's ‹ ›, moves the sentence and all the
cards together, from the first pay month to 6 ahead, and clears a picked day.

The amount opens the month's drawer: its name and dates, then rows with a small note each: **Money in** ("Salary and anything
extra", or "Expected on payday" ahead) behind the eye, **Commitments** ("Leave on their own dates"), **Spent** ("So far
this pay month", "In October", "Nothing yet") and **Saving planned** ("20% of what's left after commitments"). Under
them two tiles: "Planned a day" (RM 33, "Spread over 31 days") and "Now a day" (RM 22, "To stay on track"). A past
month's second tile is "Spent a day" ("On average"); a month ahead shows only "Planned a day".

**The Today card is gone** (round 51). Since round 81b the cards run Spending breakdown, Calendar, Salary breakdown,
then Daily spending, last.

**1. Daily spending.** Title with an info icon. `RM 22 ~~RM 33~~ a day`: today's Daily limit, with what was planned
struck through beside it only when the two round differently. The figure turns red once nothing is left. The icon
opens a drawer, "Why RM 22 a day", with the short reasoning in her numbers as two sentences, their words 18/700 in the
ink (round 51), each figure a soft blue chip:

> Your balance after commitments is **RM 1,270** and you save **RM 254** of it, so you can spend **RM 1,016** this month,
> or **RM 33** a day.
> You've spent **RM 796.50** before today, so cut down to **RM 22** a day to stay on track, and today's **RM 9.50**
> leaves **RM 12.45**.

The second follows her situation: "so you can spend RM 61 a day and stay on track"; "past it, so nothing is left until
payday"; with ", and today's RM 5 leaves RM 16" or ", and today's RM 45 puts you RM 24 over" after it, "before today"
in place of "so far". The first month says the first sentence alone, then "Today's RM 5 leaves RM 33." No formula.

Below, one column a day: "Spent each day since payday", "Spent each day in September", or "Forecast for December". A
soft line over a light area marks what was planned a day, behind the days up to today, ending square on the right edge
of today's bar (across the whole of a month passed). Days ahead have light grey
forecast bars (round 59: `--fc` is the hairline grey, `--line`; dark `#34343a`) at what they may take (today's limit this month, the plan in a later one), and today's column draws its
forecast bar behind what was spent. "Actual" and "Forecast" sit under this month's chart, "Forecast" alone under a later
month's. Tips: `8 Nov / RM 38`; `15 Nov, today / Actual RM 9.50 / Forecast RM 22`; `20 Nov / Forecast RM 22 / To stay
on track`.

**2. Calendar** (rounds 59 and 61 to 64), on the one calendar spec it shares with To-do's month.

- **Head:** the pay month's range as its title, "25 Oct – 24 Nov" (500 14/20), with 32 px ‹ › that step the pay
  months; no big date and no in-cell month names. Under it a full-width **"Heatmap | Activity"** switch, 32 tall.
  **Heatmap is the default** (round 63; decided 30 Nov).
- **The grid:** cells 48 tall, 4 px gaps, radius 8. Weekdays "Mon" to "Sun" at 500 12/16 in `--ink-3`, with no fill.
  Dates 500 13/16, Monday first, only this pay month's dates (the cells outside it stay empty). Days still to come
  are in `--ink-3`.
- **Heatmap** tints each day by what was spent ÷ the daily plan, in four steps keyed "< 33%", "33–66%", "66–100%" and
  "> 100%". The steps are the app's own colours (rounds 85 and 87): `#caf0f8`, `#90e0ef`, Spending breakdown's navy
  `#03045e` with white numbers, then `#dc2626`; dark `#90e0ef`, `#00b4d8`, `#0077b6`, `#dc2626`. Each step's date reads
  4.5:1 or more.
- **Activity** puts 6 px dots under each date: Spent `#0891b2`, Money in `#1a9150`, Commitments `#5b6472`.
- **Date marks** (rounds 62, 66 and 68): the day in focus is the soft Storelah blue disc (`#e8efff` with a `#185aff`
  number; dark `#16234a` with `#6b97ff`). Today, while another day is picked, is a soft grey disc with a 600 number.
  On a shaded Heatmap cell the day in focus is a white disc with a `#185aff` 600 number, and today aside has no disc,
  its number 600 in the step's own colour. Never borders or rings.
- **A tapped day opens a bottom sheet** like To-do's day sheet (round 64, `SHEETS["exp-day"]` in To-do's `tday`
  shell): "Today" or the weekday, the date under it, and Close. Then its money in, its commitments, then what was
  spent, each as a card of rows (`To Mum … RM 300`, "Expected" small beside one still to come; a tap opens a row's
  details under it). "Nothing spent", or "Nothing spent yet" today.
- **Every total row starts with its coloured dot**, a 6 px dot 8 px before the words (round 62): "● Total salary"
  (or "● Total money in" when there is more than salary), "● Total commitments", "● Total spent".
- Under the grid only an ended commitment's quiet line stays ("SPayLater ended 31 Jan"), in the first pay month after
  it.

**3. Salary breakdown.** It follows the pay month above, with no month header of its own. The salary with an eye
toggle: shown by default (round 87), hidden as a shimmering skeleton (`RM ▒▒▒▒`) once the eye is tapped, and the eye
also covers Money in on the calendar and in the month's drawer. One thin bar, then the rows as a tree (rounds 81b and 82): **Commitments** (opening to each by
name), **To spend** (what is spent plus what is still free; closed at first, it opens to "Already spent" and
"Remaining free to spend", each with a square swatch, and its one part of the bar splits into the navy `#03045e` (round
87; dark `#90e0ef`) and its own cyan) and **To save** ("RM 120 of 200" in red once spending eats into it, the rest "Taken from To save"). Spent is one
colour: its categories are Spending breakdown's. A month still to come has To spend with no rows; a finished one says
Spent, then Kept or Overspent over "Plan was RM 254".

There is no "Kept each month" card.

### Expenses → Data

Tabs Spending, Money in, 🔒 Commitments, 🔒 Plan, all four visible at 16/22. Tables are newest first, first column pinned,
rows 48, header row in a grey strip. A table shows 10 rows, then 10 more each time its end scrolls into view, with
bones while they come (round 54); a search shows every match. Bottom bar: seamless search and one round button: "+" on Spending and Money in, a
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

The band's "+" opens the app's Settings, the one place where things are added and numbers changed (the rule for every
template). "What's changed?" and "Change your numbers" are retired. Groups under small titles, iOS's grouped rows:

- **Add:** two tiles, each with its sticker (a Phosphor line in brand blue on a 44 pt brand-tint disc, round 60) and a
  chevron: **Spending** ("Food and transport", a shopping bag) opens the add-spend drawer; **Additional income** ("A
  bonus or side job", a gift) opens its drawer on Money in: What, Amount, Date (today or earlier).
- **Your numbers:** **Monthly salary** as one wide tile (a briefcase, "RM 3,300"), then **Commitments** ("RM 2,030 a
  month", a house) and **Planned savings** ("RM 254 a month", a piggy bank). Each opens its own step.
- No Connections group: round 48 moved connecting an AI to Home's Ask AI, and round 72 to the account's Settings
  (Connected AIs), which Home's profile button opens.
- **About:** Currency ("RM · Malaysian ringgit"), Template version (1.0.0), Author (Storelah), Created, Storage used.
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
25 Nov, round 45: "just show the values"): a typed spend or money-in row, opened from Home's Recently added, the calendar
day's spending or Data, shows read only. Since round 81 it is a white card with no band: its top row holds Expenses'
badge and Close (an xmark on a 32 px grey square), and stays in view as the card scrolls. Under it the values with no
labels: what it was on the left and how much on the right (22/28 bold:
`Chicken rice  RM 6.70`), then a spend's **Note** as plain words when it has one, then badges (24 px round grey pills, round 82): a
spend's category and day ("Food", "Today"), money in's day ("Sun 30 Aug"), a commitment's "Day 1 each month", "From
Mar 2026" and "Ongoing". "View info" (round 83), on the right, opens "Last edited: 5 hr ago" (and money in's "Added
by: You") and reads "Hide info"; it stays open while the sheet is. No "Saved in", and no labelled rows. At the card's
foot, two equal grey buttons, **Edit by voice** (blue, "Send", while it records) and **Edit**; a row that can't be
changed there (a commitment) has no foot.

**The preview floats** (round 46b, `.sv-card`, `svGrow`): from wherever it opens, it is a card that grows out of the
row that was tapped and settles at reading height, not a bottom drawer. Its centre sits about 43 px above the screen's
middle (64 px clear above it, 150 under), 16 px in from the sides, radius 20, with a soft shadow and **no ring**
(round 47; in the dark it is one step lighter than the page).
It is never taller than that room: long content scrolls inside, under the top row, which stays. It has no grab handle.
It grows over 260 ms, ease-out with a slight overshoot, from the row's rect; under Reduce Motion it fades in over 160
ms. It closes by ✕, a tap on the dimmed page, or a swipe down past 70 px. **Edit happens in place** (rounds 47, 48
and 81), and nothing moves: the same card keeps the badge alone on top, where it was, its values turn into fields in
the preview's own layout (washed values, ▾ badges), Delete sits in red just above the foot, and the foot reads
**Cancel** and **Done** (blue) where Edit by voice and Edit were. While editing, the dimmed page and the swipe don't
close it. Adding stays a drawer, and commitments keep their checked flow. While the row is on its way the card
holds the preview's shape, shimmering. Rows the app added (the read-only money sheet) and locked rows stay drawers, as
below.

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
| Cyan's words: the amount's chip (on `--surface`) and the reasoning's chips (on a light tint) `--exp-ink` | `#0077b6` | `--b1` |
| "You're on track" and "RM 108 over plan so far" | `--ink` | `--ink` |
| Activity's Money in dot `--cal-dot-in` | `#1a9150` | its own |
| Activity's Spent dot `--cal-dot-spend` | `#0891b2` | its own |
| Commitments: dot, key and bar `--cal-commit` | `#5b6472` | `#a1a1aa` |
| Spending: key and bar `--cal-spend` | `--b2` (`#00b4d8`) | same |
| Heatmap steps `--hm1` to `--hm3` | `#90e0ef` `#00b4d8` `#0077b6` | `#003459` `#00587a` `#0077b6` |
| Day in focus `--brand-tint` / `--brand-ink` | `#e8efff` / `#185aff` | `#16234a` / `#6b97ff` |
| Forecast bars `--fc` | `--line` | `#34343a` |
| Over `--c-over` | `#dc2626` | `#f87171` |
| Brand (setup CTA, wheel) | `#185aff` | `#185aff` |

The app's look is "Cyan" (#03045e, #0077b6, #00b4d8, #48cae4, #90e0ef, #caf0f8). The prototype's Colours switch and its
other three looks exist for testing; `poc.html` holds their values. Type is Geist, on the nine sizes and four weights
of `docs/design/design-system.md`. Selected states on the app page use
ink or a white fill, not brand blue.
On the app page, cards have no fill, only a hairline on top (round 53); elsewhere grey fills are `--surface`. Pagers are native scroll snap; a mouse drag steps one page.

## What the prototype can't show

- **The clock is fixed** at Sunday 15 Nov 2026, 9:41, so a row can't be watched landing.
- **Speech and Claude aren't simulated.**
- **Swipe-left Later and Done on Notifications cards** (decided 30 Nov) isn't drawn; build it from the app's existing
  swipe row (above).
- **Still open after v88:**
  1. "Show items from" (a switch per app for what reminds you) has no way in now that the Messages sheet can't be
     reached.
  2. Page titles are 700 on the board; the phone embeds Geist Bold for them since v102 (`FONTS.bold`).
  3. A commitment's preview: Coming up's commitments open it (board v111 `SHEETS["n-commit"]`); Today's, from Home's
     line, which names no row, still open the app's page.
  4. The capture prompt must pick a to-do's priority (round 51); the board can't show the model doing it.
  5. The money model's "posts a line in Notifications" (a row the app adds, a change Claude makes) predates round 57:
     Notifications now hold reminders only, so where those lines show is still to decide.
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
