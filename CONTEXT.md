# Storelah

Storelah stores what a person says or types as entries in their own apps, and shows those entries back as views. This
glossary names the things a person meets in those apps and in the templates they start from: Expenses and To-do.

## Apps and entries

**App**:
One of the person's own trackers, such as Expenses or To-do, holding one or more tables.
_Avoid_: Project, workspace, tracker

**Component**:
One card or section on an app's page, saved as data: the blocks it shows, what they read and what a tap does. It never
contains code.
_Avoid_: Widget (for new work), custom view

**Block**:
A piece of interface the app ships, such as a figure, a ring or a pay-month calendar, that components are built from.
_Avoid_: Primitive, element

**Table**:
One kind of thing an app keeps, with the same columns for every entry, like one sheet in a spreadsheet.
_Avoid_: Collection (in anything a person reads), list (unless it is one of To-do's)

**List**:
One of To-do's tables, Work or Personal: to-dos of one part of life, each on its day when it has one. A to-do moves
between lists and keeps when it was added and its Priority.
_Avoid_: Category, project, tag

**Entry**:
One row in a table: one thing said or typed, filed with its values.
_Avoid_: Record, item, transaction

**Notes**:
A free-text field on an entry for what the other fields don't hold, such as what a spend was for or a to-do's details;
labelled "Note" in Expenses and "Notes" in To-do, and shown on the entry's preview only when it isn't empty.
_Avoid_: Description, comment, memo

## Home

**Reminder**:
Something an app needs the person to see today or soon: a to-do on its day, an overdue to-do, a commitment due, a day
over its limit. Home's line ("You have 6 new reminders today") and Notifications' Today count and list the same
reminders, so the two numbers always match. The line's link opens Notifications on Today.
_Avoid_: Message, alert, nudge (for this)

**Notifications**:
The page of reminders, in two tabs: Today and Coming up (the next 14 days). Each reminder is a card on a timeline,
which swipes left to one Done, taken back on the Undo ring. It holds reminders only, nothing else.
_Avoid_: Inbox, activity, Past

**Timeline**:
How Notifications lays out its cards: one date after another, each with its Date node and a thin line down to the
next date, which ends on a small dot where it stops.
_Avoid_: Tree, feed

**Date node**:
A date's mark on the Timeline: its weekday ("Mon") small and grey over the day's number in bold, with a month row
where the month changes.
_Avoid_: Stop, dot, header

**Day in focus**:
The day a screen is about: today, or the day picked. On the Timeline today sits on a white tile and a picked other day
on the soft grey; in To-do's week and the month grids the picked day is a grey disc and today its underlined number.
Never an accent colour.
_Avoid_: Selected day, highlight, ring

**Pick a day**:
The calendar button beside Notifications' title; the date picked becomes the Day in focus and the list goes to it.
_Avoid_: Jump to date, date filter

**Done** (on a reminder):
A reminder card swiped left shows Done (a long swipe does it at once): the card leaves the list, a to-do is ticked off
in To-do, and anything else is cleared for the day. There is no Later (round 88).
_Avoid_: Later, snooze, skip, remind me (for this)

**Undo ring**:
The round button at the bottom left, level with the dock, that takes back the last change while its ring fills (4 s);
every Undo in the app is one. A toast never carries an action.
_Avoid_: Undo toast, snackbar

**Profile button**:
The round button on Home's wordmark row (the person's picture or initial; it replaced Ask AI on 30 Nov). It opens
Settings, where Connected AIs connects the AI the person already uses (Claude, ChatGPT or another) to ask about their
data. Storelah has no chat of its own.
_Avoid_: Ask AI (gone), Connect Claude (for the button), chat, assistant, avatar (for the button)

**Shelf**:
Home, and the whole of it: the wordmark row with the profile button, the reminders line, a poster per app in a sideways
row, and Recently added. There are no app Home pages: a tap on a poster opens the app, and a capture lands on the
Shelf, tossed into its app's poster.
_Avoid_: Apps grid, apps page (for this), dashboard

**Poster**:
An app's tall card on the Shelf, in its template's poster colours: its name on a dark pill, its one figure ("RM 9.50"
over "spent today") and a "+" for its one-tap add. A tap anywhere else on it opens the app. There is no Open button.
_Avoid_: App card, tile, widget

**Set up Expenses popup**:
Shown once per account over Home to an account without Expenses, before the first-open tour: "Set up now" opens
Expenses' setup; "Later" makes Expenses at once with set answers (RM 3,000 on the 25th, no commitments, nothing saved),
changed later in its Settings.
_Avoid_: Set up poster, onboarding (on screen), placeholder

**Templates tile**:
The last card on the Shelf, "Templates" over "Ready-made apps", which opens the Templates page. It replaces "Add an
app".
_Avoid_: Add an app, new app

**Recently added**:
The one list on the Shelf of every app's newest entries, newest first: the title and its value, then the app and how
long ago, as the app's badge and a timer ("10 minutes ago"). A tap opens the row's Preview.
_Avoid_: Feed, activity, history

**Preview**:
A row read before it is changed: a card that floats over the page, grown out of the row that was tapped. Edit, at its
foot, changes it by voice; Expand, beside Close, opens it where it lives with its form (Cancel, Done, Delete), in the
same card on its own app's page. Every Notifications card opens one in place. Adding something new is still a drawer.
_Avoid_: Detail sheet, popup, modal

**Day sheet**:
The bottom sheet a calendar date opens, in To-do and in Expenses alike: "Today" or the weekday, the date under it,
then what is on that day.
_Avoid_: Day drawer, day popup, day panel

**Heatmap** and **Activity**:
The two views of Expenses' calendar, switched by "Heatmap | Activity". Heatmap (the default) shades each day by what
was spent against the daily plan: "Under half", "Half to full", "Over plan". Activity puts a small dot under a day
for money in, commitments and spending.
_Avoid_: Heat view, dots view, rings

**Week strip**:
To-do's week as one row of seven days, each its weekday over its date; a tap picks the day and its to-dos show under
it.
_Avoid_: Week tiles, week grid

**Change**:
A new value for something an app already keeps, such as rent being 800 from January, added as a new entry that counts
from its date; days before that date keep the old value. Money in and commitments are what happened, so they can change
from a date already passed; a Plan is what a person means to do, so it cannot.
_Avoid_: Update, edit (for this)

**Correction**:
Fixing an entry a person typed wrong by editing it directly, which changes every day it already counted on. Rows the app
added by itself are never corrected; a person adds another row instead, which can be negative if it comes just once.
_Avoid_: Change, amendment

## Templates

**Template**:
A ready-made app built around one persona's routine; starting from it copies its tables and views into a new app.
Only Storelah's verified templates are offered (today Expenses and To-do), each once per account; people don't publish
their own, and a new app always starts from one.
_Avoid_: Starter (when meaning a featured template), preset, build (for making a new app)

**Persona**:
The one specific person a template is built around, with their numbers and their habit that goes wrong.
_Avoid_: Target user, segment

**Story**:
The short paragraph on a template's page saying the persona's pain and what the app does about it.
_Avoid_: Good for, description, about

**Setup**:
The short step-by-step flow, one question per screen with checked inputs, that sets a template's own numbers (its
salary, plan and commitments); changing them later goes through the same checked steps.
_Avoid_: Onboarding (in anything a person reads), settings form, edit

**Currency**:
The money sign every amount shows, picked once in setup's salary step: RM (Malaysian ringgit) unless another is
picked (S$, $, Rp, ฿, ₱). Settings' About shows it. Storelah never converts between currencies.
_Avoid_: Locale, money format

**Priority**:
How much a to-do matters: Low, Normal (the default) or High. Only High shows, as a "High" badge on its row. The
capture picks it from what was said.
_Avoid_: Type, importance, urgency

**Example phrase**:
A short sentence a person can say to add an entry, listed under "Say it like this" on a template's page.
_Avoid_: Prompt, hint, sample

## Money

**Commitment**:
An amount that leaves every month before any spending, such as rent, a car loan, PTPTN, money to family or an
instalment. It runs from its From date until its Until date, or stays ongoing if it has none.
_Avoid_: Bill, fixed cost, recurring expense, subscription

**Spending**:
What a person pays for day to day, one entry at a time, on top of commitments. It is never planned ahead and never
repeats by itself, which is what separates it from a commitment.
_Avoid_: Expense, cost, transaction

**Savings**:
The set amount a person puts aside each pay month from what is left after commitments ("save RM 254 a month"), kept in
the Plan. It is never asked or offered as a percentage; a share of what is left is only ever said beside it. Salary
breakdown says it as To save.
_Avoid_: Keep, savings share, savings rate, savings goal

**Kept**:
What a finished pay month's money in came to after its commitments and spending, said beside what the Plan was
("Plan was RM 254"); "Overspent" when it is below nothing. Only a finished pay month has a Kept: the one under way has
To spend and To save.
_Avoid_: Left, saved, balance, leftover

**Free to spend**:
What is left of the money in after the pay month's commitments and the savings: the most a person can spend in the pay
month.
_Avoid_: Budget, disposable income, balance, allowance

**To spend**:
Salary breakdown's spending money for a pay month still running or to come: what has been spent so far plus what is
still free to spend. In the pay month under way it opens to Already spent and Remaining free to spend; in one still to
come it is free to spend, with nothing under it.
_Avoid_: Spent (for the month under way), budget, allowance

**Already spent**:
Under To spend, what the pay month under way has spent so far, in one colour (its categories are Spending
breakdown's).
_Avoid_: Spent (under To spend), used

**Remaining free to spend**:
Under To spend, in the pay month under way, free to spend less what has been spent so far, never below nothing.
_Avoid_: Still free to spend (before revision 11), left, remaining, balance

**To save**:
Salary breakdown's savings for a pay month still running or to come: the Plan's amount, less whatever spending past
free to spend has eaten in the one under way ("RM 120 of 200", the rest "Taken from To save"). A finished pay month
says Kept or Overspent instead.
_Avoid_: Savings (on Salary breakdown), Kept (for the month under way)

**Plan**:
The savings a person means to put aside each pay month, as amounts kept as rows in its own table; each row counts from
its From date until the next row starts, and a row cannot be backdated. Salary is not part of the Plan. (A row from
before the amounts held a share in percent until the release gave it the amount that share came to.)
_Avoid_: Settings, config, threshold, goal (in anything a person reads)

**Money in**:
Money that reaches a person, either every month or just once, kept as rows in its own table, one for each source. What
repeats, such as a Salary or tutoring, gets a new row from the app on its own day; only a Salary starts a new pay month.
_Avoid_: Income (in anything a person reads, except the one-off's name, Additional income), deposit, credit

**Additional income**:
Money in that comes just once, such as a bonus or a side job, added by the person as a row in Money in on its date. It
never repeats and never starts a pay month; "Additional income" names the Settings tile and the step that add it,
while the table keeps its name, Money in.
_Avoid_: Extra money, one-off income, top-up (that is the app's own row)

**Salary**:
Pay that repeats every month on its payday: when the day comes, the app adds a row to Money in by itself, for what the
last pay month's Salary rows and top-ups came to. No fixed figure is kept; the rows are the amount. A new amount can
start from a date already passed.
_Avoid_: Plan (for this), recurring income

**Top-up**:
A row the app adds when a new Salary amount is entered late, for the difference on each Salary row already added, on
that row's date. The earlier row stays as it was.
_Avoid_: Replacement, overwrite

**Payday**:
The day of the month a person sets for their Salary to land, which starts a new pay month.
_Avoid_: Pay date, salary date

**Pay month**:
The days from one payday to the day before the next, whether or not money landed, named after the calendar month it
ends in, so 28 Jun to 27 Jul is July. Money in, commitments and spending all count in the pay month their date falls in.
When pay lands on a different day, a person can move that one pay month's start, which moves its Salary row with it and
leaves the payday as it was.
_Avoid_: Month (when the dates matter), pay cycle, billing cycle

Daily spending's key says "Last month" for the pay month before the one on show: its bars on the days still to come are
what that pay month spent on the same day, counted from payday.

**Daily limit**:
What is left of free to spend divided by the days to the next payday, worked out again each morning, so overspending
one day lowers every day after it.
_Avoid_: Allowance, per-day budget, advised limit
