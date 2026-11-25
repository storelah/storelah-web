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
between lists and keeps when it was added; a Work to-do also has a type.
_Avoid_: Category, project, tag

**Entry**:
One row in a table: one thing said or typed, filed with its values.
_Avoid_: Record, item, transaction

**Notes**:
A free-text field on an entry for what the other fields don't hold, such as what a spend was for or a to-do's details;
labelled "Note" in Expenses and "Notes" in To-do, and shown on the entry's preview only when it isn't empty.
_Avoid_: Description, comment, memo

## Home

**Messages**:
What needs the person now from every app, such as an overdue to-do or a day over its limit: one pill at the top of
the Shelf ("6 new messages") that opens a sheet of every item, each app's under its badge, one line a row. Done clears
an item, and on a to-do also ticks it off in To-do; "Show items from" chooses which apps put items in it.
_Avoid_: Up next, Catch up, inbox, notifications (those are the Notifications page)

**Later**:
Hiding a Messages item for a set time (10 minutes, 30 minutes, 1 hour), after which it comes back; reached by swiping
the item left or holding it.
_Avoid_: Snooze, skip, remind me (for this)

**Shelf**:
Home's first page and where it opens: the wordmark, the Messages pill, a poster per app in a sideways row, and
Recently added. "Open" on a poster pushes that app's own Home page; its back button and the dock's Home return here.
_Avoid_: Apps grid, apps page (for this), dashboard

**Poster**:
An app's tall card on the Shelf, in its template's poster colours: its name, its one figure ("RM 12 left today"), its
one-tap add and "Open". The last poster is "Add an app".
_Avoid_: App card, tile, widget

**Recently added**:
The one list on the Shelf of every app's newest entries, newest first, each row under its app's badge with when it was
added. Each app's own Home page keeps its own list too (Expenses' Entries, To-do's Recently added).
_Avoid_: Feed, activity, history

**Preview**:
A row read before it is changed: a card that floats over the page, grown out of the row that was tapped. Edit opens
its form as a drawer from the bottom.
_Avoid_: Detail sheet, popup, modal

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

**Savings share**:
The percentage of what is left after commitments that a person puts aside before spending ("save 40%").
_Avoid_: Savings rate (that is a share of the whole salary), savings goal

**Kept**:
What is left of a pay month's money after its commitments and spending; the savings share is the least a person aims
to keep by the next payday.
_Avoid_: Left, saved, balance, leftover

**Free to spend**:
What is left of the money in after the pay month's commitments and the savings share: the most a person can spend in
the pay month.
_Avoid_: Budget, disposable income, balance, allowance

**Plan**:
The savings share a person means to keep, kept as rows in its own table; each row counts from its From date until the
next row starts, and a row cannot be backdated. Salary is not part of the Plan.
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

**Daily limit**:
What is left of free to spend divided by the days to the next payday, worked out again each morning, so overspending
one day lowers every day after it.
_Avoid_: Allowance, per-day budget, advised limit
