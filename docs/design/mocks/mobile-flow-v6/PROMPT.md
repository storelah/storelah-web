# Mobile UI revision: implementation prompt

You're updating the Storelah mobile app (`apps/mobile`, Expo / React Native) in `/Users/lijie/Desktop/PERSONAL-PROJECTS/data-app`.

## The concept

The concept mock is `docs/design/mocks/mobile-flow-v6/`:
- `index.html`: open it in a browser.
- `render@2x.png`: a static render.
- `flow.pdf`: the same render as a PDF.

The top row is the user flow:
1. Home
2. Home scrolled
3. App Overview
4. Data
5. Record

The bottom row shows the Data page in each of the three apps.

Treat the mock as a CONCEPT, not a pixel spec:
- Keep the current code's design system: tokens, Geist type, primitives, glass header buttons, the GlassOrb, the existing components.
- Change only what is listed below.
- Anything not listed stays as it is in the code today.
- Sample data in the mock is illustrative.

Before coding, read:
- `AGENTS.md`
- `docs/architecture/mobile.md`
- `docs/design/design-system.md`, especially "One fact, once" and "Small screens"

These are phone changes; don't change desktop or web layouts.

## Hard rules

- **One fact, once.** No value appears twice on a screen, and nothing labels the obvious. Audit every screen before you finish.
- **No decorative icons.** Icons are only for controls: back, gear, search, dock, chevrons, checkboxes. No app-icon tiles, no glyphs before card titles, no dot legends. The one exception is the Data grid's small column-type hints (section 5).
- **No app-colour theming.** Colour carries status only:
  - green `#16a34a` and red `#dc2626` for trends and over-limit bars
  - red for Delete
- **Reusable components, not hardcoded ones.** Build generic, prop-driven pieces and drive each app's screens from its schema as data:
  - `StatCard`
  - `TrendIndicator`
  - `BarChart` (with an optional limit line)
  - `ProgressBar`
  - `CategoryBars`
  - `SegmentedControl`
  - `DataGrid`
  - `RecordSheet`
  - `ListRow`

  Never use component names, field names or sample data that are specific to one template.
- **Secondary text contrast.** On light surfaces, secondary text uses `#6b6b73` (4.5:1 or better), replacing `#8b8b94`. The dark Home band keeps `#8b8b94`.

## 1. Home (screen 1)

**Summary cards.**
- Grey `#f6f6f7` cards, as now. The title sits top-left. The card's status goes in the top-right corner and nowhere else. The big value sits under the title.
- Remove:
  - the "New" badge
  - the "vs last month (…)" lines
  - corner values such as "RM 3K"
- **Trend:** a zigzag arrow plus a percentage, with no background, pill or border.
  - Its colour follows meaning: rising spend is red, rising workouts or tasks done are green.
  - Hide it when the previous period is 0 or missing.
- **Finance:**
  - "Spent this month": the value, the trend top-right, and a 6px progress bar (spent ÷ budget). No subline under the bar.
  - "Last 7 days": a bar chart of the past 7 days, with today last and labelled "Today". A dotted line marks the daily limit (monthly budget ÷ days in the month). Bars at or under the limit are ink; bars over it are red. Show the value only above today's bar. The corner label is "RM X/day".
- The other templates follow the same pattern: two cards, the status top-right.

**Below the cards.**
- The button reads "Open ›", not "Open <App>", because the switcher already names the app.
- The switcher keeps "+ New".
- The list heading reads "Recent" with the count and a chevron, not "Recently in <App>".

**Lower band.** It stays black.

## 2. Home scrolled (screen 2)

- Once the white sheet scrolls away, two things stick to the top on the black band:
  - the app switcher, at the SAME size and style as on screen 1 (don't shrink it)
  - the "Recent 24 ›" header under it
- Entries continue below, grouped by day. Each day header carries the day's total.

## 3. Bottom dock (every screen)

Replace the full-width tab pill with a compact floating dock:
- **Pill:** 216 × 52, centred, 8px above the home indicator.
- **Mic orb:**
  - 56px, raised so its top sits 12px above the pill and it forms the peak of a triangle.
  - A 2px ring in the background colour.
  - Keep the "Aa" badge at 26px.
- **Apps grid:** on the left. A plain glyph with no capsule, and a 4px dot for the active tab.
- **Bell:** on the right.
- **Fade:** a gradient behind the dock into the page background.
- **Removed:** the separate table-toggle circle on app pages.
- **Content inset:** bottom insets must let the last row clear the orb.

## 4. App page: Overview | Data

Replace the current view toggle (the extra circle next to the dock) with a segmented control "Overview | Data" under the header. It is full width with a `#f6f6f7` track and the selected segment white. Data and Settings must stay visible views. Don't hide them in a menu.

### Overview (screen 3)

- Don't repeat Home's summary on this page: remove the month-total and budget card.
- "Last 7 days" bar chart first: the same component as Home's, larger, with a value on every bar.
- "By category": the top categories with label, amount and bar. No % column, because the bar length already shows the share.

## 5. Data page (screen 4 and the bottom row)

The Data page must read unmistakably as a data table, distinct from the card pages.

**Above the grid**, top to bottom:
1. **Segmented control:** "Overview | Data", with Data selected.
2. **Table tabs:** underline tabs, one per table (up to 3), each with its count ("Expenses 24 · Income 3 · Budgets 5"). The selected tab is ink with an ink underline; the others are grey. A hairline sits under the row.
3. **Toolbar row:** right-aligned, with a round search button and a black "+ Add row" pill. Don't repeat the row count here, because the tab already shows it.
4. **The table:** no card or border around it; it runs full-bleed.

**Grid.**
- **Header row:**
  - On `#f6f6f7`, 12–13px Medium grey.
  - Each column name has a small type hint before it: T for text, RM for currency, a tag for choice, a calendar for date, a checkbox for boolean, a clock for duration.
- **ID gutter:** first, showing the record's DB serial ID ("#127", small mono grey). Rows are sorted by ID descending, so the newest insert is on top.
- **Pinned column:** the identifying field (What / Task / Workout), pinned with a soft shadow on its right edge. Long text truncates.
- **Scrolling:** the other columns scroll horizontally. The next column is cut off at the right edge, to show it scrolls.
- **Rows:**
  - 44px, with cell lines between rows and columns.
  - Numbers right-aligned with tabular figures.
  - Values shown raw and formatted by type: dates "21 Oct 2026"; booleans as a checkbox cell.

**Per template, as in the mock's bottom row.**
- **Finance Expenses:** # | What | Amount | Category | Payment | Date …
- **To-do Tasks:** # | Task | Done | List | Due
- **Exercise Workouts:** # | Workout | Duration | Muscle group | Date

## 6. Record sheet (screen 5): tap a row

- **Sheet:** a bottom sheet about 85% tall, with a grabber, over the dimmed Data page.
- **Header:** "Expenses · #127" in small grey, then the record's title. Don't repeat the title as a field row below.
- **Fields:** every field in schema order, formatted by type.
  - A short value is a label/value row.
  - A long value is a stacked block: label above, full text below, never clamped.
  - A boolean is a switch.
  - Tags are neutral chips.
- **Field names:** use the same names as the grid columns (e.g. "Payment").
- **Editing:** fields edit in place, so there's no Edit button.
- **Footer:** "Added <date, time>" in grey.
- **Delete:** a plain red text button at the bottom, with no fill or border. It confirms with an action sheet.

## 7. Starter templates

- Keep three starter templates: Finance, To-do list and Exercise. Their tables and fields are as in the mock's Data pages:
  - Finance: Expenses / Income / Budgets
  - To-do: Tasks / Lists
  - Exercise: Workouts / Exercises / Goals
- Remove the other starter templates from the picker. Existing user apps built from them keep working.

## Done means

- Screenshot-compare every listed screen against the mock on the iPhone 18 Pro simulator. It should match the concept while using the existing components and tokens.
- Unlisted screens are unchanged.
- Nothing overlaps the dock.
- The one-fact audit is clean.
- Mobile tests and typecheck pass. Add unit tests for:
  - the derived numbers: daily limit, trend % and its hide rule, budget %
  - the grid's column-width and type-format helpers
- Open a PR to main with before/after simulator screenshots for each listed screen.
