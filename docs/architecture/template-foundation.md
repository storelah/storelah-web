# Template foundation

Status: design, 2026-11-03. Implements [ADR-004](../decisions/adr-004-components-as-stored-data.md) and the approved
[Expenses](../design/expenses-template/README.md) and [To-do](../design/todo-template/README.md) templates. Terms are in [`CONTEXT.md`](../../CONTEXT.md). The prototype
(`poc.html`) wins over this page, except for the limits the README lists.

This is server-driven UI: the server sends each component's definition and its figures, and the apps draw blocks they
ship. Storage never supplies code.

- Three small vocabularies live in code: blocks and their actions (what can be drawn and tapped), step kinds and fixed
  screens (what can be asked), engines (what can be worked out). Everything else is data.
- A pure engine decides, one server module writes, one trigger refuses the rest.
- Cards read. Their one write is `toggleDone`, on open tables with no engine, through the existing PATCH. No config can
  change a money figure.

| Adding | Needs |
| --- | --- |
| A template on the existing vocabulary, with setup questions that fill rows or card settings | One spec file. No migration, no app release. |
| A locked table | An engine. In v2 only commands write locked rows, so `checkTemplateSpec` refuses a locked table without one. |
| A block, action, step kind or sheet | Schema, mobile view, fixture, its `since`. A widget kind touches about 13 places today. |
| New logic | One engine module. |

Blocks are named for what a person sees and take only `tone` and enums, never colour, size or spacing. Motion lives inside
them, so neither a template nor an AI can break the feel. The one motion choice in config is a `pager`'s `glide`, an
on/off for a pager that takes no swipe: it glides between pages (To-do's week) or jumps (revision 1's Salary breakdown).
The block can't tell those apart by their shape, and frozen cards can't be changed, so the card says which.

## 1. Template spec v2

Optional closed keys on `TemplateSpecSchema` (`packages/shared/src/templates/spec.ts`). No `specVersion` means today's
one-click path. Expenses, with `fields`, `components` and `preview.facts` abridged:

```json
{
  "specVersion": 2,
  "revision": 2,
  "app": { "name": "Expenses", "slug": "finance", "description": "...", "icon": "wallet", "iconColor": "green" },
  "collections": [
    { "key": "expenses", "label": "Spending", "description": "...", "fields": ["item, amount, category, date"],
      "write": "open",
      "data": {
        "sort": [{ "by": "date", "dir": "desc" }, { "by": "entry", "dir": "desc" }],
        "columns": [{ "field": "item", "label": "What" }, { "field": "amount", "label": "Amount (RM)" }, { "field": "category" }, { "field": "date" }],
        "add": { "title": "Add a spend", "editTitle": "Edit spend", "fields": [{ "field": "item", "label": "What", "placeholder": "Nasi lemak" }, { "field": "amount", "max": 10000, "placeholder": "0.00" }, { "field": "category", "default": "food" }] } } },
    { "key": "income", "label": "Money in", "description": "...", "fields": ["source, amount, date"],
      "write": "open", "signedField": "amount",
      "data": {
        "sort": [{ "by": "date", "dir": "desc" }, { "by": "entry", "dir": "desc" }],
        "columns": [{ "field": "source", "label": "What" }, { "field": "amount", "label": "Amount (RM)" }, { "field": "date" }, { "meta": "added_by", "label": "Added by" }],
        "add": { "title": "Add money in", "editTitle": "Edit money in", "fields": [{ "field": "source", "label": "What", "placeholder": "Bonus" }, { "field": "amount", "int": true, "min": 1, "max": 100000 }, { "field": "date", "default": "today", "max": "today" }] } } },
    { "key": "commitments", "label": "Commitments", "description": "...", "fields": ["what, amount, day (text), from, until"],
      "write": "locked",
      "data": {
        "sort": [{ "by": "entry", "dir": "desc" }],
        "columns": [{ "field": "what" }, { "field": "amount", "label": "Amount (RM)" }, { "computed": "on", "label": "On" }, { "field": "from" }, { "computed": "until", "label": "Until" }],
        "lockedAction": "change" } },
    { "key": "plan", "label": "Plan", "description": "...", "fields": ["from, keep"],
      "write": "locked",
      "data": { "sort": [{ "by": "from", "dir": "desc" }], "columns": [{ "computed": "shown_from", "label": "From" }, { "computed": "until", "label": "Until" }, { "field": "keep" }], "lockedAction": "change" } }
  ],
  "engine": {
    "kind": "pay_month_money",
    "tables": { "spending": "expenses", "moneyIn": "income", "commitments": "commitments", "plan": "plan" },
    "period": { "naming": "ends_in" },
    "repeats": [{ "name": "Salary", "amount": "$answers.salary", "day": "$answers.payday", "startsPayMonth": true }]
  },
  "setup": {
    "values": { "left": { "op": "-", "a": "$answers.salary", "b": "$answers.commitments.sum" } },
    "checks": [{ "value": "$values.left", "op": ">", "than": 0, "step": "commits" }],
    "writes": [
      { "table": "commitments", "rows": "$answers.commitments", "with": { "from": "$engine.firstStart" } },
      { "table": "plan", "row": { "from": "$engine.firstStart", "keep": "$answers.keep" } }
    ],
    "steps": [
      { "id": "salary", "kind": "money", "answer": "salary", "title": "What's your salary?", "sub": "What lands in your account each month.", "hint": "After EPF and tax.", "min": 500, "max": 100000 },
      { "id": "payday", "kind": "dayWheel", "answer": "payday", "title": "When does it come in?" },
      { "id": "commits", "kind": "list", "answer": "commitments", "title": "Your monthly commitments", "sub": "Rent, loans, family, instalments.", "columns": ["what", "amount", "day"], "hint": "Give it a name, like Insurance.",
        "tally": { "from": "$answers.salary", "firstLabel": "Salary", "label": "Left", "shortLabel": "Short by" },
        "change": { "tallyFrom": "$money.next.in", "firstLabel": "Money in", "allowShort": true } },
      { "id": "keep", "kind": "percent", "answer": "keep", "title": "How much of the {values.left|rm} do you want to keep?", "options": [10, 20, 30, 40], "default": 20, "labels": ["Keep", "Spend"] },
      { "id": "ready", "kind": "summary", "lead": "You can spend", "figure": "$money.perDay", "unit": "a day until your next payday", "cta": "Start",
        "rows": [
          { "label": "Salary", "value": "$answers.salary" },
          { "label": "Commitments", "value": "$money.commitments", "minus": true },
          { "label": "Keep {answers.keep}%", "value": "$money.keepAmount", "minus": true },
          { "label": "To spend", "value": "$money.free", "total": true }
        ] }
    ]
  },
  "change": {
    "rows": [
      { "title": "Extra money, just once", "sub": "A side job, a bonus", "opens": "addMoney" },
      { "title": "Money every month", "sub": "{money.sourcesLine}", "opens": "sources" },
      { "title": "My commitments", "sub": "{now.commitments|rm} a month", "path": ["commits", "when"] },
      { "title": "How much I keep", "sub": "{now.keepPct}% of what's left", "path": ["keep", "when"] }
    ]
  },
  "layout": {
    "fixed": true,
    "home": { "entries": { "table": "expenses", "title": "item", "value": [{ "field": "amount" }], "day": "date" } },
    "page": { "views": ["overview", "data"] }
  },
  "preview": { "today": "2026-11-15", "facts": "Aina's facts, as the engine reads them" },
  "components": ["Pay month, Today, Daily spending, Calendar, Salary breakdown, and a form per open table"]
}
```

- **Step kinds are shipped screens;** their content is config. "Change your numbers" runs the same kinds, and a step's
  `change` key holds what differs. In a change, answers start from next pay month's income and the rows in effect at its
  start, each with its name's newest `until` (`poc.html` draftFor). Editing a list row sets Amount, On and Ends. `when` is a
  fixed screen, not a step kind, because its tally is the engine's.
- **Setup needs no engine.** `values` derives figures with `custom`'s `{ op, a, b }`. `checks` are declared and re-run on
  the server. `writes` puts answers in rows. `$answers` in a component's config is filled in at adoption, and
  `checkTemplateSpec` uses each answer's `min` when checking that config. The money engine is one consumer, through
  `engine.repeats`. So "What's your membership?" can set Cost per visit's `cost` with no code. That's a fixture; Gym ships
  with no setup.
- **Words live beside what they label:** steps, card trees, `data`, `change`. There is no separate copy bag. The Story and
  examples stay in their `templates` columns (`drizzle/0013_template_story.sql`). The engine's refusals are app words in
  the engine.
- **Data's columns:** `field` is a stored value, `meta` comes from the row (`added_by`), `computed` comes from the engine
  (a commitment's On and Until, a Plan row's shown From and Until), worked out on the phone from the facts route in section
  4, and `when` joins a date field with its time field, as To-do's When reads ("15 November, 8 pm"). `data.sort` orders
  by up to four keys: an empty value sorts last whichever way, and a yes or no sorts no first, never set included, so
  To-do's open ones come first and its undated ones last. The rows route pages a table in that same order, so a page
  loaded later never lands among the rows the apps already drew: by the existing keysets when the order is one (newest
  entry first, or the date then the entry, as Spending and Money in are, which never repeat or skip a row added while
  someone scrolls), else every key in SQL by offset (`records.ts` keysetOf, dataOrderSql).
  A commitment's `day` is text, `"25"` or `"last"`, checked by the commands: a select allows 30 choices
  (`build/blueprint.ts:55`), and a number can't hold "Last day". On reads "25th" or "Last day".
- **`layout.fixed`** means the app's structure is the template's: no column editing, no removing or reordering cards, no
  Customise, no spec export. It sets `schema_locked` on all the app's tables. The server refuses in words on `saveView`,
  `designView`, component delete, component order, the field routes, `GET spec` and `POST /api/templates`. Expenses sets
  it, as its tables are the engine's, and so does To-do (the owner's decision of 2026-11-06), as its cards lean on each
  list's date, time and type. The old Gym and To-do fixtures keep their column editing.
- **Only setup builds these.** `toBlueprint` throws on a spec with `setup` or `engine`, and `POST /api/build` refuses one in
  words, including through a saved conversation's slug. Otherwise Customise gives an Expenses with open tables and no engine.
- **Spec-only keys.** `write`, `signedField` and `data` go on a spec-only extension of `bp.collections.items`.
  `BlueprintSchema` stays closed, so an AI build can't lock a table or widen a currency field.

**Existing templates.**

- No `specVersion`: same schema path, same `toBlueprint`, same `/adopt`. Kedai, Trip, Habits and the starters don't change.
- Gym and the old To-do (`todo-list`) become v2 for `layout.home.entries` only. No engine, no setup, and their `widget` cards stay. `value` is a
  list: the first non-empty wins, formatted by its field's unit, and an empty one draws nothing. `day` is the row's date
  field or when it was added.

  ```json
  { "table": "lifts", "title": "exercise", "value": [{ "field": "weight" }, { "field": "minutes" }], "day": "date" }
  { "table": "tasks", "title": "title", "value": [{ "field": "due", "prefix": "Due" }], "day": "added" }
  ```

- Gym's second Home card moves from Heaviest set to Cost per visit, as the prototype drew it before v55 left Gym out
  (`card2`). It's config only, and both stay on the page.
- `checkTemplateSpec` must migrate before its version check (`spec.ts:94`), and `adoptTemplate` must use the migrated spec.
  Otherwise a stored template stops being adoptable after a component version bump.
- `checkTemplateSpec` leaves `blocks` out of `lintBlueprint`, as it does `custom`, and runs `checkBlocks` as an error
  instead. `lintPage`'s "a form for every collection" skips locked tables, or `templates:seed` refuses the template. Open
  tables keep their forms because web's Data uses them.

**The app's copy.** Adoption copies, and runtime never reads the template. Template edits never reach existing apps.

| Column | Holds |
| --- | --- |
| `apps.template_slug`, `apps.template_revision` | Its link to its template ("Made from Expenses template"). Set on every adoption from now on. Null on old apps. |
| `apps.config` jsonb | `engine`, `setup`, `change`, `layout`, each table's `data` and `minCatalogue`, frozen at adoption |
| `apps.engine_state` jsonb | The engine's own state, section 4 |
| `apps.client_key` | Setup replay, section 7 |
| `collections.write_policy`, `schema_locked`, `signed_field_key` | Table rules, section 5 |
| `fields`, `components` rows | As today |

The wire mappers list their fields (`src/lib/apps.ts:386,394`), so each column above that the phone needs goes through
`wireApp`, `wireCollection` and `contracts.ts`, additively.

## 2. A stored component

A new registry type, `blocks`, beside `widget` and `custom` on the same seam: module, `VIEWS`, `getAppBundle`, batch route.
`config.collection` stays the primary table, so `collectionOf`, `componentProblem` and `getAppBundle` don't change.

Daily spending, whole, as revision 2 has it (the fallback's nine lines abridged):

```json
{
  "type": "blocks",
  "version": 1,
  "title": "Daily spending",
  "config": {
    "key": "daily_spending",
    "collection": "expenses",
    "home": { "order": 2 },
    "summary": { "figure": "$now.limit", "format": "rm", "caption": "a day", "overIf": "$now.pastIt" },
    "values": { "now": "money.today", "page": "money.payMonth" },
    "state": {
      "why": { "type": "bool", "default": false },
      "pm": { "type": "period", "default": "current", "shared": true },
      "calDay": { "type": "date", "default": null, "shared": true }
    },
    "pages": { "by": "payMonth", "state": "pm", "from": "first", "to": 6, "onSwipe": [{ "do": "set", "state": "calDay", "to": null }] },
    "tree": {
      "b": "card", "id": "card", "kids": [
        { "b": "title", "id": "title", "text": "Daily spending", "info": [{ "do": "toggle", "state": "why" }] },
        { "b": "sheet", "id": "why", "state": "why", "text": "Why {now.limit|rm} a day", "kids": [
          { "b": "lines", "id": "whyLines", "lines": [
            { "text": "You planned to keep **{now.keepAmount|rm}** ({now.keepPct}%) after commitments." },
            { "text": "So you can spend **{now.free|rm}** this month, or **{now.perDay|rm}** a day." },
            { "if": { "all": [{ "not": "$now.firstMonth" }, "$now.hasSpentToday"] }, "text": "You've spent **{now.spentBefore|rmShort}** before today." },
            { "if": { "all": [{ "not": "$now.firstMonth" }, { "not": "$now.hasSpentToday" }] }, "text": "You've spent **{now.spentBefore|rmShort}** so far." },
            { "if": { "all": [{ "not": "$now.firstMonth" }, "$now.pastIt"] }, "text": "That's past it, so nothing is left until payday." },
            { "if": { "all": [{ "not": "$now.firstMonth" }, "$now.cutDown"] }, "text": "Cut down to **{now.limit|rm}** a day to stay on track." },
            { "if": { "all": [{ "not": "$now.firstMonth" }, "$now.onTrack"] }, "text": "You can spend **{now.limit|rm}** a day and stay on track." },
            { "if": { "all": ["$now.hasSpentToday", "$now.over"] }, "text": "Today's **{now.spentToday|rmShort}** puts you **{now.overBy|rmShort}** over." },
            { "if": { "all": ["$now.hasSpentToday", { "not": "$now.over" }] }, "text": "Today's **{now.spentToday|rmShort}** leaves **{now.left|rmShort}**." }
          ] }
        ], "fallback": { "b": "reveal", "id": "reveal", "open": "$state.why", "kids": [{ "b": "lines", "id": "whyInline", "lines": ["the same nine"] }] } },
        { "b": "figure", "id": "rate", "value": "$now.limit", "format": "rm", "was": "$now.perDay", "overIf": "$now.pastIt", "caption": "a day" },
        { "b": "pager", "id": "months", "kids": [
          { "b": "dayColumns", "id": "chart", "days": "$page.days", "zone": "$page.perDay", "forecast": "$page.forecast",
            "caption": "Spent each day since payday", "pastCaption": "Spent each day in {page.name}", "futureCaption": "Forecast for {page.name}",
            "legend": { "actual": "Actual", "forecast": "Forecast" },
            "tips": { "today": "today", "actual": "Actual", "forecast": "Forecast", "later": "To stay on track" } }
        ] }
      ]
    }
  }
}
```

The sheet opens over the page on a new build. An older build doesn't know `sheet`, so it draws the `fallback`: the same
lines in place, under the title, as revision 1 had them.

On Home a `pager` draws its current page only. Home is itself a sideways pager, so this is the block's behaviour, not
config.

**Reads.** `reads` is a superset of `custom.queries`: `custom`'s `value`, `series` and `rows`, plus `table` and `period`.
They run through `customData` (`src/lib/records.ts:995`), which gains an explicit day range and a date field beside its
presets. Salary breakdown's ring:

```json
"reads": { "cats": { "table": "expenses", "kind": "series", "aggregate": "sum", "field": "amount",
  "groupBy": { "field": "category", "bucket": "value" }, "period": { "by": "payMonth", "offset": "page" } } }
```

`period` is `{ by, preset?, offset?, field?, toDate?, upTo?, onward? }`.

- `by` is `"calendar"` with a `preset`, or `"payMonth"`.
- `offset` is an integer from the current period, back or ahead (catalogue 5: To-do's tomorrow), or `"page"` for the
  page the card's pager is on, whatever its `pages.by`.
- `field` is the date field to filter by, default the table's. Checked by `lintRelated`.
- `toDate` stops at the same point in the period, as `previousPeriodToDate` does.
- `upTo` reads everything dated up to the period's end, earlier periods included; `onward` everything from its start on,
  later ones included (catalogue 4: To-do's overdue and upcoming). A `rows` read sends at most its `limit` (24) and how
  many match, `count`.
- `fromToday` (catalogue 5) starts a calendar period no earlier than that many days after today: this week's with 2 is
  the rest of the week after tomorrow, and none of it from Saturday on (To-do's "This week" set). Not by page, not with
  `upTo`.

A read's `sort` is `{ field, direction, then? }`: `then` is a second field for rows the first leaves level, in the same
direction, before the entry number (To-do's sets: by day, then by time, so two to-dos on one day come in the order of
the day). A read with `home: false` is left out of Home's batch (`?surface=home`) when Home shows none of it (since
revision 3 To-do's sets feed Home's summary too, so none of the templates' reads has it). Neither carries a `since`: an
older build ignores them.

To-do's Done this week counts `{ "by": "calendar", "preset": "week", "field": "done_at" }` and compares with the same plus
`"offset": -1, "toDate": true`. Other tables go through `lintRelated`, so `planFieldRemoval` sees them.

A `days` read (catalogue 2) is rows grouped by their local day over its period: each day with entries, first day first,
its count from SQL, and its first `limit` entries (24 at most) in the read's `sort`. A month holds more than the 24 rows
a rows read returns (`MAX_CUSTOM_ROWS`), so this is how a calendar opens a day's entries. Its period is a pay month, a
month, a week or a day, never a year or `upTo`, and the plan keeps at most `MAX_READ_DAYS` (62) of them, the longest page:
a pay month a new payday has stretched runs up to 46 days. The calendar's spent rows:

```json
"reads": { "bought": { "table": "expenses", "kind": "days", "period": { "by": "payMonth", "offset": "page" },
  "sort": { "field": "date", "direction": "asc" } } }
```

**Values.** `values` names engine groups, computed on the server: `money.today` once, `money.payMonth` per page. A card
can't compute a money figure; it can only pick named outputs. Booleans such as `cutDown` are engine outputs, so config picks
lines but never decides them.

**Bindings.**

- A reference: `$now.left`, `$page.days`, `$read.cats`, `$state.calDay`, `$item.date`. A series also has `.count` and `.sum`,
  computed in SQL over all its groups, not over the 24 points it returns (`MAX_CUSTOM_ROWS`).
- Text with holes: `{now.limit|rmShort}`, and `**` for bold. Formats are `rm`, `rmShort` and `rm2`, each with its "RM ",
  `number`, `percent`, `days` ("1 day", "10 days"), and for a date `dayMonth` ("25 Oct") and `ordinalMonth` ("15th
  November").
- Conditions: a reference, `{ "not": ... }`, `{ "all": [...] }`, or `custom`'s `{ value, op, than }`.
- Values also allow `custom`'s one arithmetic step, `{ op, a, b }`, over reads only, never over a money value.

**Tap actions.** A tap is an ordered list from a closed set. Only `toggleDone` writes. Otherwise an action opens a fixed
screen, and the screen writes through the numbers route.

| Action | Does |
| --- | --- |
| `set`, `toggle` | Change state: select a day, change a period, show the reasoning |
| `openSheet` | A fixed drawer: `{ "do": "openSheet", "sheet": "moveStart", "pm": "$page.key" }` |
| `scrollTo` | Another component by `key`. The next action runs after a fixed 340 ms, 0 under Reduce Motion, as the prototype's `seeDay` does. RN fires no end event when the card is already in place. Built on `TileRegistry` and `scroll-anchor.ts`. |
| `navigate` | `{ "do": "navigate", "to": "data", "table": "expenses" }` |
| `openRow` | `{ "do": "openRow", "row": "$item.id" }`, since catalogue 2: the entry a list draws opens in its drawer, as Data opens it. Only on a block's entry taps (its catalogue `entryTaps`: a day's spent rows, a To-do day's rows), and `checkBlocks` refuses any other `row`. |
| `toggleDone` | `{ "do": "toggleDone", "row": "$item.id" }`. Uses the card's `doneField` and optional `doneAtField`, and goes through `PATCH /api/records/[id]` as actor person, so `decide` still rules. `checkBlocks` refuses it on locked and engine tables, and holds `doneField` to a yes or no field of every table the block draws rows from (both of To-do's lists). |

**Shared state.** `state` is declared per card and lives on the phone only, in one zustand store per app, read with selectors,
so a change redraws only its readers (zustand 5.0.15 is already in `apps/mobile`). The store lasts until the process ends,
across Home, Overview and Data, as the prototype's `S` does. A card's own state is keyed by its component and where it
is drawn: Home stays drawn under the app page, so a sheet opened on one doesn't open on the other. `shared: true` keys it
by name, where cards using it share it.

In revision 2 one pay month drives the page (`poc.html` pmSet): the pay month header, Daily spending, Calendar and Salary
breakdown all page by the shared `pm`, from the first pay month to 6 ahead, so the header's ‹ › or a swipe on any pager
moves all four. Each card a person can page by hand clears the shared `calDay` in its `onSwipe`, so any move clears the
calendar's picked day. Salary breakdown's pager doesn't swipe and has no ‹ › of its own; it only follows. `checkPage`
holds `pm` to one type across the cards. Setting a pager's state fetches its target page first, for every card that
pages by it, and a `set` on a page state waits for them, so the four cards move together and the glide shows real bars.
Pages between draw a same-height skeleton. The eye is shared state too
(`showIncome`), because it also covers Money in on the calendar and in the pay month's sheet. It returns to hidden only
on a cold start.

Revision 1 tied two cards with a tap instead, Calendar's `Spent ›` (`poc.html` seeDay in v28): pick the day, `scrollTo`
Daily spending, then `set` its pager to the calendar's page. Apps set up from revision 1 keep that tap until they are
upgraded, so `scrollTo` and its timing stay.

**Upgrading an app to a new revision** (founder decision of 2026-11-06). `pnpm release` runs `pnpm templates:upgrade`
(`scripts/templates-upgrade.ts`) after the seed: every app made from a template on an older revision takes the current
revision's cards, in its order, its frozen config from the spec (`appConfigOf`, so `minCatalogue` rises with them), and
each field its tables share with the spec (the same key and type) the spec's description and options, as the app
(`actor: "app"`, which a locked table's columns need).
That is an app set up from Expenses (its `setup` and the engine's state) and one adopted from To-do (its fixed `layout`,
section 11). A card both revisions have keeps its id, a new one is added and a dropped one deleted. Rows, tables and the
engine's state never change (nor do the tables' columns), and an app adopted from the old Finance template of the same slug (no `setup`, no engine)
is left alone, as is every other app. A second run finds nothing to do. `agent/tests/templates-upgrade.test.ts` holds it
to that, from revision 1's cards (`packages/shared/test/expenses-r1.ts`, `todo-r1.ts`).

**Validation.** Three checks in `packages/shared/src/blocks/check.ts`.

- `checkTree(config)`: one TypeBox schema per block, closed, walked by code, because the shared walker has no recursive
  keyword (`registry/validate-typebox.ts`). Budgets: 80 nodes, depth 8, 16 reads (To-do's week reads 14), 24 rows.
  `summary` is required. It also runs
  on read through `validateComponentConfig`, which gets no tables: `defineComponent` gains an optional `check`, because a
  flat schema can't reach the tree.
- `checkBlocks(config, { tables, engine, catalogue })`: every table, field, value, state, node id and sheet resolves, plus the
  money rule below.
- `checkPage(components)`: keys are unique, scroll targets resolve, and a shared state name has one type.

The last two run at seed, adoption and any edit.

**Versioning and migration.**

- A card stays at `version: 1`. Mobile's `drawFor` (`apps/mobile/src/renderer/Renderer.tsx:108`) draws a Problem on any
  version mismatch, so a bump breaks every older build.
- Change within v1 is additive only.
- A breaking change gets a new block name and the old one keeps drawing. `migrateUp` stays available for a rewrite that
  ships with a forced update.
- `CATALOGUE_VERSION` in `blocks/catalogue.ts` counts every addition to the vocabularies: blocks, actions, step kinds, sheets,
  `opens` values and engine kinds, each with its `since`. A template's `minCatalogue` is worked out from all of them when
  `cachedPublished()` loads, and copied to `apps.config` at adoption.
- Builds send `x-catalogue: n`. The server uses it for two things. First, hiding a template from a build below its
  `minCatalogue`: the gallery (`GET /api/templates`, after the shared cache) doesn't list it, and its page (`GET /api/templates/[slug]`)
  and `/adopt` answer 404, as if it were gone (`cache.ts` tooNewFor). Second, `POST /api/records` reads the blanks of a
  build on catalogue 3 or 4, whose drawer sent To-do's "No date" as "", as the null a newer build sends (`form-entry.ts`
  olderBuildBlanks), so that to-do stays undated. A request with `x-client` and no `x-catalogue` is treated as version 0; web sends neither and sees
  everything. `n` is the newest catalogue the build draws (`DRAWN_CATALOGUE`, `apps/mobile/src/renderer/tree/drawn.ts`), not
  `CATALOGUE_VERSION`: it rises only once every block and action up to it has its phone view, which a test holds it to.

**What an older build does.**

| Build | Sees |
| --- | --- |
| Predates `blocks` | `overviewComponents` filters by its compiled `OVERVIEW_TYPES` (`Renderer.tsx:47`), so no cards and no Problem. Data works, and server rules apply. It sends no `x-catalogue`, so it doesn't list Expenses, and `/adopt` refuses it. |
| Knows `blocks`, not this block | The node's `fallback` subtree; else `optional: true` hides it; else the whole card draws `summary`, with "Update Storelah for the full card". |
| Unknown action | That tap does nothing. |
| Unknown attribute | Ignored. |
| Below a template's `minCatalogue` | Doesn't list it. |
| Below an adopted app's `minCatalogue` | "Update Storelah" in place of any flow it can't run: Change your numbers, a sheet, a step. Cards and Data follow the rows above. |

**How an AI edit would be checked.** Structured output refuses recursive schemas (`registry/custom.ts:14`), so a model
returns non-recursive ops by node id: `setProp`, `insert` (one childless node), `remove`, `move`, `setRead`. Then
`applyOps`, `checkBlocks`, `checkPage`, a dry run of the load on the person's own rows with no Problem, and save, on
`saveView`'s flow. Ops can't reach the engine, table rules or commands. The schemas are closed, so a style key is a refusal.

Money cards have one more rule, because no check can tell whether words match a figure. On a card whose `values` name an
engine group, an op may move or hide a node and nothing else: no change to a `value`, `overIf`, caption, line text or read
period. `checkBlocks` refuses arithmetic over money values and literal digits in text on these cards, at seed too. So these
are all refused: `{ "op": "+", "a": "$now.left", "b": 500 }`, `"$now.free"` under "left today", `overIf: false`, "You can
spend {now.free|rm} a day", and a week's `setRead` under a pay-month card.

Ids go in from day one because a tree can't gain them cheaply later. `blocks/ops.ts` and its tests wait for the first product
path that calls them; no PR here adds them.

**Widgets and custom.** Both stay, and `WIDGET_KINDS` freezes.

- A `widget` card is already a row on the page, so Gym and To-do need no wrapper.
- `custom` has a mechanical path: its queries are already `reads`, and each of its block types gets a catalogue block if and
  when `custom` retires.
- A widget kind retires through a pure `widgetToBlocks(kind)`, gated on read parity against `agent/tests/widget-data.test.ts`
  and on `useTick`'s patch. `toggleDone` is what lets `open_items` and `item_board` retire.
- Fixtures prove the vocabulary now, with no new read code, each asserting full parity with its widget:
  - Gym's Cost per visit (`defaults.ts:980`), past 24 visits.
  - To-do's Done this week (`defaults.ts:687`), trend included.
  - To-do's Today (`defaults.ts:683`), with `toggleDone`.
  - A Gym month heatmap with a calendar-month pager and no engine.
  - A no-engine setup that sets Gym's `cost`.

## 3. The block catalogue

Everything below is drawn on mobile, except that `taskRows` has only its schema and fixture until a template first uses it.

| Where | Element | Block or fixed |
| --- | --- | --- |
| Pay month | "This cycle [25th Oct – 24th Nov] you've spent [RM 806]." over "RM 108 over plan so far." (revision 3) | `sentence`: parts with `chip`, `label`, `tap`, `stop` and `line`, revision 2's header as its `fallback` |
| | Revision 2: "Pay month", **This November**, ⓘ, ‹ › of 32 px, the pill `25 Oct – 24 Nov ⌄` | `monthHeader` with `eyebrow`, `info`, `size: "page"` |
| | Its drawer: name and dates, then its figures | `sheet` |
| | Money in with the eye, Commitments, Spent, Saving planned, each with its note | `keyRows` with `note`, `eye` |
| | "Planned a day", "Now a day" or "Spent a day" | `tiles` |
| Today | "RM 21" and "left today" | `title`, `figure` |
| Daily spending | Title and info icon | `title` |
| | `RM 21 ~~RM 33~~ a day` | `figure` with `was` |
| | "Why RM 22 a day" and its reasoning, two sentences with each figure a chip | `sheet`, `lines` with `style: "sentence"` (older builds: `reveal`) |
| | Chart pager | `pager` |
| | Columns, the planned zone, grey forecast bars, today's forecast behind it, Actual and Forecast, tips | `dayColumns` with `zone`, `forecast`, `futureCaption`, `legend` |
| Calendar | "25 Oct – 24 Nov" (the year when it ends in another) on one row with ‹ › of 32 pt, then "Heatmap \| Activity" (revision 8) | `monthHeader` with `size: "title"`, `year`, `views` (a text state, `calView`; older builds: the plain row of `text`) |
| | Revision 3 to 7: **15** large over "November 2026", ‹ › stepping the pay months | `monthHeader` with `size: "cycle"` (`day` over a pay month; older builds: its name), `pick` |
| | Moved note, ended lines | `note` |
| | "Mon" to "Sun", 48 pt cells, the day in focus on a soft blue disc, today aside; Heatmap: a fill by spend over the daily plan, its key "Spent of daily plan:"; Activity: a dot each for money in, commitments and spending, their key (revision 8) | `payCalendar` with `weekdays: "plain"`, `view`, `heat` (`per`, `steps`, `label`, `words`), `key` |
| | Revision 3 to 7: weekday bar, grid, month names, today, marks, selected date, the key under it | `payCalendar` with `weekdays: "bar"`, `key` |
| | A tapped day in a sheet: "Today" or "Sunday" over "25 October", money in over "● Total salary" (or "Total money in"), commitments over "● Total commitments", every thing bought over "● Total spent", "Nothing spent", "Nothing on this day" (revision 8) | `dayCards` with `in: "sheet"`, `today`, `salaryTotal`, `moneyTotal`, `nothing`, `spentRows`, `total`, `commitTotal` (older builds: inline) |
| | Revision 3 to 7: **14th November**, white cards opening in place, every thing bought over "Total spent", "Nothing spent" | `dayCards` with `head`, `spentRows` (a `days` read, rows tap `openRow`), `total` |
| Salary breakdown | `RM ▒▒▒▒` and eye | `hiddenAmount` |
| | Commitments, Spent, Kept bar | `stackedBar` |
| | Its key and tap details | `keyRows` |
| | Ring, "Spent on", categories | `ring`, with `shades` by tone |
| Revision 1 only | Thin bar under "left today" | `meter` |
| | Calendar's `November 2026` with ‹ › and the pill; its Money in, Commitments and Spent rows | `monthHeader`, `keyRows` |
| | `Spent ›` to Daily spending, its darker pick and `Sun 8 Nov · RM 38 ✕`, the dotted line | `dayCards` `spentTap`, `dayColumns` `pick`, `line` |
| | "Daily limit", `RM 42 / RM 32.77`, bar and notch | `limitBar` |
| To-do's summary | "You have **1 overdue item** and **4 due today**.", each count a button; "You're all caught up this week."; or "Start by creating your first to-do" / "Nothing coming up", "Speak into the app" and the wave | `dueSentence` (revision 3, on Home too; revision 2: `dueSummary`, the app page only) with `sets`, `ahead` and the text state `set`, over the week's card |
| To-do's week | "This week" or "16 – 22 Nov" alone on the row of ‹ ›, Today away from this week (revision 8) | `monthHeader` with `size: "title"`, `today`, over the page's `range` |
| | Revision 2 to 7: **November**, "This week" under it, ‹ › of 32 px | `monthHeader` with `size: "page"`, `sub`, over the page's `title` and `range` |
| | Seven tiles, four a row: the day, "2 Work" and "2 Personal" in grey, or a tick; Today's badge on its corner; the picked one tinted; a dot per week of the month | `weekTiles`, with tones `list1` and `list2`, `set` and `dots` |
| | "Today 15th Nov" folding open, then Work's to-dos and Personal's: tick, title, type, time badge | `dayList` (rows tap `openRow`, ticks `toggleDone`) |
| | In its place, a set: "Overdue", "Today", "Tomorrow" or "This week", "4 to-dos", its to-dos by day (no day over a one-day set's), "Work · Task" under each | `dayList` with `sets`, `set`, `tomorrow`, `one`, `many`, `allDone` |
| To-do's month | "November" (" 2027" when it isn't this year) on one row with ‹ › (revision 8) | `monthHeader` with `size: "title"`, `year` |
| | Revision 2 to 7: **15** large, "November 2026" under it, ‹ › level with it | `monthHeader` with `size: "day"`, `pick` (older builds: "This November" with its `key`) |
| | Each date shaded by how many of its to-dos are left (1 to 5+), the date marks, the key "To-dos 1 2 3 4 5+" (revision 8) | `monthGrid` with `shade` (`label`, `steps`) |
| | Revision 2 to 7: weekday bar, grid with the months either side left empty, today, a badge per list under each date, the picked date, the key under it | `monthGrid` with `key` |
| | A tapped date in a sheet: one list in time order with its ticks, or "You're free today", "You're free tomorrow", "You're free", "Nothing was due" (revision 8; an older build also offered "Add a to-do" from today on, gone since round 88) | `listCards` with `in: "sheet"`, `today`, `free`, `add` (older builds: inline) |
| | Revision 2 to 7: **15th November** to-dos, a card per list ("2 to do" or "All done") opening into its rows | `listCards` |
| To-do's Home | "Recently added": every to-do, newest added first, how long ago, when it's due | Fixed, fed by `layout.home.recent` over `layout.lists` |
| Any card | Layout | `card`, `stack`, `row`, `text` |
| | A to-do list with its check | `taskRows`, on today's `TaskRow` |
| Home | Cards | Components, chosen by `config.home.order`, else `homeWidgets` and `glanceComponents` for old types |
| | Header, card pager, dots, "Open ›" | Fixed |
| | The apps page, first: Up next over what most needs doing across the apps, "Apps" over a card per app, the Add card | Fixed, fed by each app's `notify` and `layout.home.card` through `GET /api/home/now` ([notifications.md](notifications.md)) and each money app's facts; To-do's card counts its nearest day on the phone ([mobile.md](mobile.md) "Home's apps page") |
| | Entries half | Fixed, fed by `layout.home.entries`. Old apps derive it from the first table as `today.ts` does, and keep a row's check where `doneRule` or `flagRule` gives a rule. |
| | Capture rows, following a filed capture, its flight | Fixed, as today, on every app |
| | Floating bar and mic | Fixed |
| Data | Tabs, grid, search and add bar, swipe, "Change your numbers" | Fixed, fed by `collections[].data` |
| Drawers | Add a spend, Add money in, their edit forms | Fixed, fields from `data.add` |
| | Read-only row, "It was a different amount", Fix this row, Add another, source sheet, start wheel, Connect Claude | Fixed in code |
| Flows | Setup runner | Fixed, steps from `setup` |
| | What's changed? | Fixed, rows from `change` |
| | Money every month, When does this start? | Fixed in code, figures from the engine |
| Other | Template page, Settings, Notifications | Fixed in code |

Dotted tips belong to the blocks that have labels. Pager, height easing and tap-into-view are inside blocks; a pager's
`glide` only says whether one that takes no swipe still glides.

Catalogue 2 added `sheet`, `tiles` and `openRow`. The `days` read and the `days` and `ordinalMonth` formats came with
revision 2 but carry no `since`, as read kinds and formats never have: only revision 2's cards use them, and those need
catalogue 2 for their blocks anyway. A new attribute (`eyebrow`, `info`, `size`, `was`,
`zone`, `forecast`, `futureCaption`, `legend`, the `actual` and `forecast` tips, `head`, `spentRows`, `note`, `eye`) has no
`since`: an older build ignores it. Revision 2's pay-month sheet and tiles are `optional`, and its reasoning sheet falls
back to a `reveal`, so an older build still draws every card. A blocks entry is never removed: apps set up from
revision 1 keep its blocks until they are upgraded.

Catalogue 3 added To-do's `weekTiles`, `dayList`, `monthGrid` and `listCards`, which draw each list of the card's `lists`
(its name, its `days` read, its tone and the field under a title) by day, and the tones `list1` and `list2`. Their new
attributes elsewhere, `monthHeader`'s `sub` and `key`, the `pager`'s `glide` and a week's or month's `title` and `range`,
carry no `since` (a build that ignores `glide` steps the week with no glide). To-do needs catalogue 3 for its blocks,
so a build that draws less isn't sent it (`x-catalogue`), and every card has a `summary` an older build and the web
draw: "5 to do this week", "17 to do this month".

Catalogue 4 added `dueSummary` (prototype v68), To-do's summary over its week, drawn on the app page alone, and the tone
`accent`, the app's own colour. It is `optional`, so a build on catalogue 3 draws the week's card without it. Its sets
(`sets`: each its key, name, word, tone, what it says with none, and per list a `rows` read, by day then time, left out
  of Home's batch) are also `dayList`'s, which
shows the one in the text state `set` in the day's place, and `weekTiles` picks no day while one shows. The text state
type (a few named things, or none), a `rows` read's `count` and a read period's `onward` (from the period's start on,
with no end, which a `days` read can't take) carry no `since`: only catalogue 4's cards use them. Nor do the new
attributes of older blocks: `monthHeader`'s `size: "day"` and `pick` (an older build draws its `text` and `key`, as
revision 1 had them) and `monthGrid`'s `key`.

Catalogue 5 (prototype v69, the founder's rounds of 9 Nov) added `sentence`, Expenses' pay month as one sentence of
words and chips, drawn on the app page and on Home (where a chip opens the app page), with revision 2's header as its
`fallback`; and `dueSentence`, To-do's summary of revision 3, on Home too (a count there opens the app page with its set
shown: `store.ts` handOff), saying what's overdue and the first of its `soon` sets with any left ("4 due today"), a full
stop after the last (`stop`), and `caughtUp` when none of them is; `ahead`, value reads of what's still to do from today
on, tells that from `clear`. `dueSentence` is a new name so that a build on catalogue 4, whose `dueSummary` would say
the new sets in revision 2's words, leaves it out (`optional`). The phone draws both names with one view. With no
`since` (an older build ignores them): a set's `soon`, `oneDay`, `noun` and `none`; `weekTiles`' `dots`; `lines`'
`style: "sentence"`; `payCalendar`'s `weekdays: "bar"` and `key`; `monthHeader`'s `size: "cycle"`, which a build on
catalogue 4 draws as the page's name, not as its `day` that named a pay month by the month it starts in; `dayCards`'
`total`; the tone `good`; the format
`ordinalShort` ("25th Oct"); a read period's `fromToday` and positive `offset`; and `money.today`'s `overPlan`, how far
the spending before today is past the plan's pace, in whole ringgit (`poc.html` pmSum). Setup's `summary` step gained,
with no `since`, a `title`, a `bar` (Commitments | Savings | Spending under "Salary RM 3,300", from rows with a `tone`)
and a `month` in words ("This November has **31 days**."): "Your numbers".

Revision 5 (prototype v70, the board's rounds 29 to 35) added, with no `since` (an older build ignores them, and
`DRAWN_CATALOGUE` stays 5): `monthHeader`'s `today`, a small button beside `sub`, away from the page that holds today,
that brings it back; `dayList`'s `group` (a bool `state`, the button's `label`, `other`), a tree button grouping the
day's checklist by list and its `subField`; and `dayCards`' `commitTotal`, the day's commitments as one card over
"Total commitments". Each table's `data` gained `view`, a row's preview before its form (section 11).

Revision 8 (the board's v88, rounds 59 to 66: one calendar spec for Expenses' calendar and To-do's month) added, with no
`since` (an older build ignores each, `CATALOGUE_VERSION` and `DRAWN_CATALOGUE` stay 5): `monthHeader`'s `size:
"title"`, one row of `text` on the middle of ‹ › with no large day and no key, which a build that doesn't know it draws as
its plain row of `text` and ‹ ›, its `year` (the page's end year when it isn't today's) and `views` (a switch under the
row setting a text state: Expenses' "Heatmap | Activity", `calView`, which `resetPeriods` puts back to the Heatmap each
time the page opens); `payCalendar`'s `weekdays: "plain"`, `view` and `heat` (a day's fill by what it spent over
`$page.perDay`: below `steps[0]` step 1, up to and including `steps[1]` step 2, past it step 3, the ratio rounded to 3
decimals, a plan of nothing counting as step 3; `render/calendar.ts` heatStep), which an older build draws as revision 1's
letters with the signs and their key; `monthGrid`'s `shade` (how many to-dos are left on a date, 1 to 5 or more); and
`in: "sheet"` on `dayCards` and `listCards`, the day tapped in a sheet rather than under the grid (an older build draws it
inline), with their words: `today`, `salaryTotal`, `moneyTotal` and `nothing` on Expenses' day, `today`, `free` and `add`
on To-do's. The money engine marks an item of money in that the source starting the pay month posted or will post
(`salary`), for "Total salary". The headers lose their ordinals: To-do's inline head reads `dayMonth`, and Expenses' sheet
has none. The board's one-row week strip is not part of revision 8.

Revision 9 (the board's v93 and v94, rounds 50 to 54 and 61 to 65; not yet released, PR #151) added, again with no
`since` (an older build ignores each, `CATALOGUE_VERSION` and `DRAWN_CATALOGUE` stay 5):

- **To-do**: `weekTiles`' `strip`, the week as one row of seven days (each its weekday over its date, the day in focus on
  the soft blue disc), which an older build draws as its tiles; `dayList`'s `bare`, the picked day's to-dos under the
  strip with no head of their own and never folded, in the day sheet's single lines, and a free day said as the day sheet
  says it (`free`: "You're free today"; `add`'s "Add a to-do" only on an older build, since round 88); and round 51's
  **priority**. Every to-do on both lists
  has a `priority` select, Low, Normal or High, Normal when nothing says otherwise, in place of Work's type (Meeting,
  Email, Task, Idea), which leaves the spec. A day's rows show only a "High" badge (`badge` on `dayList` and
  `listCards`: `field`, `is`, `text`); the preview's badge says "High priority", "Normal priority" or "Low priority" (a
  view line's `suffix`, `or` for a row with none, `strong` for the choice in the app's ink); Data has a Priority column
  (a column's `or`, so a to-do from before priority reads Normal, which the rows route's `?q=` matches too); the form
  has a Priority row after Notes, Normal for a new one. The capture picks it from what was said, through the field's
  context and its choices' words (EXTRACT sends the context and the three values with every To-do table:
  `agent/tests/capture-extract.test.ts`). The tree button's grouping keeps its lists, with no headings of type.
- **Expenses**: the pay month sentence ("This pay month [25 Oct – 24 Nov] you've spent [RM 806]", "You're on track", no
  ordinals and no full stops) and no Today card on the app page (round 51: Home's poster says it), which the upgrade
  deletes, every other card keeping its id.
- **Both**: their app pages are white, each card a hairline on top instead of a grey card (round 53); that is the
  phone's drawing of a fixed layout, not config, so revision 8's apps take it too.

`templates:upgrade` takes both templates' apps to it at release. For To-do it adds `priority` to each list at the spec's
position, as revision 6 added `notes`; Work's `type` field and every value stored in it stay (the upgrade never removes a
field), shown nowhere, and the model no longer reads a description for it from the spec, though the field keeps its own.
`agent/tests/templates-upgrade.test.ts` holds it from revision 8, and the upgrade path job (`.github/workflows/tests.yml`,
`upgrade-base` locally) seeds a revision 8 To-do whose release `scripts/upgrade-writes.ts` checks; the legacy chain's
apps have no template revision, so it holds none. `packages/shared/test/todo-r8.ts` keeps revision 8's tables, which the
older cards' checks read.

Revision 11 of Expenses (the board's v110, rounds 81b to 85) added, with no `since` (`CATALOGUE_VERSION` and
`DRAWN_CATALOGUE` stay 6): a `breakdown` row's `parts` (each a `label`, a `value` and a `tone`), the row being what they
come to, opening in place onto them with a square swatch each, its part of the bar splitting into theirs while open; and
the tone `used`, what has been spent of the money to spend. Salary breakdown's running month is Commitments, **To spend**
(`parts`: Already spent, `$page.spent` in `used`, and Remaining free to spend, `$page.stillFree` in `spend`) and **To
save** ("RM 120 of 200" once spending has eaten into it, the rest "Taken from To save"); Spent is one colour, its
categories Spending breakdown's, so the card reads no `cats`. A later month's To spend is `$page.free` with no rows; a
finished month keeps Spent and Kept or Overspent. An older build ignores `parts` and draws To spend's `value`
(`$page.free`, which is To spend unless spending has eaten into To save). The cards run Spending breakdown, Calendar,
Salary breakdown, then Daily spending (round 81b), and Home's card (`layout.home.card`) is what was spent today, with
its sen ("RM 9.50 spent today", round 84; the poster leaves its pill out). `templates:upgrade` takes revision 10's apps
to it in place, every card keeping its id; `packages/shared/test/expenses-r10.ts` keeps revision 10 whole for the
upgrade's test and the phone's, which still draws its Spent by category. The heatmap's final colours (round 85) are the
phone's (`ui/tokens.ts` HEAT_LIGHT, HEAT_DARK), not config.

Revision 12 of Expenses (the board's v112, round 87) changes one value: the shared state `showIncome` defaults to
shown on the three cards that hold it (the pay month, Calendar and Salary breakdown), so the salary and money in show
until the eye hides them. `templates:upgrade` takes revision 11's apps to it in place; an older build reads the same
default. A card from before (revision 10's fixture) still starts hidden, as its own config says.

**Fixed behaviour the config doesn't carry.**

- A negative typed row opens with "Taken off", shows its absolute value and keeps its sign on save.
- Just-saved rows come in with no colour (board round 94): a new row opens into place on Data and Home, a row a command
  touched rises in on Data. Commands and writes return the row ids they touched; the phone keeps them for 10 seconds,
  each place playing them once (`apps/mobile/src/store/row-in.ts`).
- The Story's `**` draws bold on the template page, because its figures are bold in the prototype.
- Connect Claude opens `claudeConnectUrl`. Its connected state comes from `useConnections`, and Disconnect uses the existing
  route. The connection is the account's, not this app's.

**Data.** Apps with no `data` config keep today's grid, and Expenses' Data is built beside `DataGrid`, not inside it.
`data.sort` is the prototype's order: Spending and Money in by date then entry, Commitments by entry, Plan by From, on the
existing `(collection_id, occurred_at, seq)` index. Search covers all rows: `GET /api/collections/[id]/rows?q=` matches the
words Data shows in the table's columns (`shownCell`, `whenCell`: "15 November, 8 pm", "Yes") and `Added by`, never a value as
stored that no column shows, so "8 pm" finds a to-do and "20:00" doesn't. Locked tables are read whole and matched on the
phone, computed columns included, so "Ongoing" finds rows.

**One pager.** `apps/mobile/src/ui/Pager.tsx`, an `Animated.ScrollView` with `pagingEnabled` and a 250 ms `withTiming`
height, serves Home and the cards. It replaces Home's `Gesture.Pan`. Expenses' Pay month and Salary breakdown set
`swipe: false` and jump to the pay month they follow (revision 2's Salary breakdown has no arrows of its own; it follows
the Pay month header). To-do's week sets `swipe: false` and
`glide: true`: its ‹ › step it, gliding and easing its height as a swipe would, and a sideways swipe on it is Home's,
which moves to the next app (`poc.html` v58).

**Web.** A `blocks` view (`src/components/renderer/views/blocks.tsx`) draws `summary` as one plain card, `WidgetFallback`
style. No pagers, no calendar, no second renderer. Data shows the same rows, with Add hidden on locked tables and app rows
read-only. Column editing is hidden when `layout.fixed`. A template with `setup` shows the notice in decision 1 in place of
Use and Customise, on the template page and the preview sheet.

**The data route.** `GET /api/apps/[slug]/data` keeps its shape. `data` is already `Type.Unknown()`, so old builds are
safe. `ComponentDataByType` gains `blocks`:

```json
{
  "now": { "left": 21, "limit": 21, "over": false },
  "reads": {},
  "pages": { "6": { "page": { "key": 6, "from": "2026-09-25", "to": "2026-10-24", "name": "October" }, "reads": {} }, "7": { "page": { "key": 7 }, "reads": {} } },
  "window": { "first": 0, "current": 7, "last": 7 }
}
```

- **Pages are generic.** `pages.by` is `payMonth`, `month` or `week`; `from` and `to` are `"first"` (pay months only),
  `"current"` or an integer offset. The server supplies `page.key`, `from`, `to` and `name` for any `by`, and a week's or
  a month's `title` and `range` (`blocks/pages.ts` pageOf): a week's month, its Thursday's, over "This week", else its
  dates in short, "16 – 22 Nov" or "26 Oct – 1 Nov" (prototype v70; it said "Next week" and "Last week" before); a
  month's "This November", "December" or "January 2027" over "1 – 30 November".
  `window` counts
  in that unit. The money engine adds its fields (`days`, `perDay`, `free`) only for `payMonth`.
- **`key`** is absolute: a pay-month index with 0 the first, `YYYY-MM`, or the week's Monday. An offset would shift every page
  at midnight on payday.
- The response carries the current page and its neighbours, so a pager follows the finger.
- `GET /api/components/[id]/data?page=<key>` fetches further pages when a pager settles or its state is set. Calendar's future
  pages come from the engine, with no read.
- `?surface=home` limits the batch to Home's cards and their current page, and leaves out their reads marked `home: false`.
- `LoadCtx` gains a per-request `money()` memo at both its construction sites (`component-data.ts:52`, web `Renderer.tsx:51`):
  Money in, Commitments, Plan, sources, state and spending by day, read once in one REPEATABLE READ transaction, so two cards
  never disagree and a tick committing mid-read can't count a Salary twice. `withTenant` runs at READ COMMITTED today, so it
  gains an option.
- Template previews get a `previewBlocks` twin in `packages/shared/src/templates/preview-data.ts`, running the same engine
  over `spec.preview.facts`.

## 4. The money engine

`packages/shared/src/money/`: pure, over plain facts, `YYYY-MM-DD` strings and integer sen. `today` is always passed in.

| File | Holds |
| --- | --- |
| `ymd.ts` | Date maths; a missing day falls on the month's last day |
| `calendar.ts` | Natural and shown start of `pm`, `pmOf(date)`, current, name |
| `schedule.ts` | `amountOn(source, natural)`, occurrences, `nextDue`, expected rows |
| `values.ts` | `today(facts)`, `payMonth(facts, pm)`, `limitOn(day)`: the named values |
| `commands.ts` | `applyCommand(facts, cmd, actor)`, `previewChange(facts, draft, pm)`, `moveBounds(facts, pm)` |
| `audit.ts` | `audit(facts)`: the invariants |

`applyCommand` returns effects (`inserts`, `patches`, `deletes`, `restores`, `sources`, `state`, `notices`) or a refusal in
the prototype's words. `patches` also carries the new date of each Money in row a moved start takes with it, and an insert
with a `beside` posting is stored as typed. `src/lib/money/store.ts` loads facts in one REPEATABLE READ transaction, with what's waiting in the
locked tables' trash, and applies effects. The phone runs the same engine on `GET /api/apps/[slug]/money`, so the When
wheel's tally moves without a network; the server recomputes on save.

Commands: `newAmount`, `newDay`, `stopSource`, `removeSource`, `addSource`, `changeCommitments`, `changeEnds`, `changeKeep`,
`fixCommitment`, `fixPlan`, `deleteRow`, `restoreRow`, `moveStart`, `differentAmount`. They arrive at
`POST /api/apps/[slug]/numbers`, which shares the union with the MCP tool `change_numbers`. They are idempotent by content:
a repeated `differentAmount` finds a difference of 0, and a repeated `newAmount` replaces its own step. A command runs `audit`
on its result, and refuses rather than write a state the tick would reject.

`changeCommitments` carries only what changed: `rows` (new, or a new amount or day), `removed` (names) and `ends`. A name left
out stays as it is, so Claude changing one row or a second device's edit can't end the rest. The phone works this out from
its list against the rows it opened on, as the prototype's `draftCommitsAt` does. `changeEnds` is `ends` alone, with no date.
`deleteRow` and `restoreRow` take a locked table's row: Spending and Money in rows stay on the record routes. `deleteRow` also
returns `recounts`, the months a person reads before it goes, so the sheet can ask for them without writing.

**"No fixed figure is kept".** No current-amount column exists anywhere. What's stored is dated steps, because a future
amount has no row to read. The past is rows. A row's amount is the step in effect on its natural date. Top-ups keep this
true: `row + its top-ups = step`, so "what last pay month's rows and top-ups came to" is the invariant, and `audit` and a
property test hold it. `Unpaid leave −200` is a one-off beside the row, outside that sum, so it isn't carried.

**Stored.**

| Where | What |
| --- | --- |
| `apps.engine_state` | `{ firstStart, setupOn, paydays: [{ from, day, sourceId, after, anchors: [{ ref, was }] }], moved: { natural: shown } }`. Payday history and moved months. A later `paydays` entry's `from` is the first natural start on `day`, and `after` is the last pay month's natural start on the day before, because `from` alone can't say it: a new day first landing on 10 Dec follows 25 Oct when set on 15 Nov, and 25 Nov when set on 26 Nov. Two entries can't follow the same pay month, so the one added last wins, and dropping it brings the other back. An anchor's `ref` is `step:<source>:<its date now>`, `commitment:<id>` or `plan:<id>`. An anchor whose `was` is the row's date now marks a row the entry left where it was. Always read whole, one small object per app. |
| `repeat_sources` | `id, tenant_id, app_id, name, name_key, day, starts_pay_month, steps jsonb [{ from, amount }], until, next_natural, next_due, held_reason, attempts, retry_at`. RLS. Partial uniques: active `name_key`, one active starter per app. Partial index on `next_due`. |
| `repeat_postings` | `record_id pk (no FK), tenant_id, app_id, source_id, natural, kind repeat\|topup\|beside, of_record`. Partial unique `(source_id, natural) where kind = 'repeat'`. RLS. Cascades from the app. |
| Rows | Commitments and Plan are ordinary rows in locked tables. App rows are `records.source = 'app'`. |

A typed row has no posting, except a one-off beside an app row. `records` gains no column, and `deleted_records` needs no
change. Nothing hidden can leak through a plain `select` of `records`.

**The one-off beside an app row.** `differentAmount` writes a typed row: `source = 'form'`, Added by You, edited and deleted
like any typed row, as the prototype does (`poc.html` saveDiff). Its `beside` posting links it to the app row. `net` sums live
rows only, so after she deletes the −200, saying she got 3,100 again adds a new −200. Changing its date drops the link in the
same transaction (`poc.html` save). When the trash purge removes it, `writeRecords` deletes its posting. Tests: delete then
re-enter; a date edit then `moveStart`, which leaves it behind.

**Natural versus shown.** `natural` is identity, and drives step and Plan lookups. A row's day is `occurred_at`'s local date,
which decides the pay month. `occurred_at` follows `data.date` by trigger, so a cleared date falls to `created_at` and the ring
and Spent can't disagree.

**Re-anchoring.** A future Change (a source's step after its first), commitment or Plan row whose From equals an old natural
start means "from that pay month". `newDay` and a new-starter `addSource` (`poc.html` saveMonthly) move it to that same pay month's
new start, counted from today: the third start ahead stays the third. Every other date was typed and stays. So does a source's
first date, which Add another asks for and the prototype's new day leaves alone (`poc.html` saveDay). If the move would pass the
row's Until, the row keeps its dates. Each `paydays` entry records what it moved in `anchors`, and `removeSource` puts them back.
It also records any row it left where it was, with `was` that row's own date: one already on one of its new starts, or one it
couldn't move. A date typed earlier that happens to fall on a start isn't taken to mean that pay month, by this change or a
later one. A new day that hasn't landed is replaced rather than followed: what was there before it goes where the next change
alone would take it, and what was put on its starts since moves to the same pay month's new start. Claude's step or Plan From
must be a pay-month start or the source's first date, or it's refused with the next payday in words, because the wheel offers
no other.

| Case | Result |
| --- | --- |
| Rent 800, day 25, From 1 Jan 2027, new day 20 | Stays 1 Jan. 25 Dec still charges 750. |
| Rent 800 From 25 Nov, Until 30 Nov, new day 10 | Keeps both dates. |
| Plan 30% from 25 Jan, Salary stopped, Job on the 10th from 1 Dec | Starts ahead become 10 Dec, 10 Jan, 10 Feb, so From 10 Feb. Fix finds its pay month. |
| Then remove Job | From 25 Jan again. |
| Tutoring from 25 Nov on the 28th, new day 30 | Stays 25 Nov. First row 28 Nov, in the month under way. |
| Salary stopped, Job from 10 Dec on the 10th, new day 20 | Stays 10 Dec. 20 Nov to 19 Dec has nothing in; first row 20 Dec. |
| Rent 800 From 1 Jan 2027, new day 1, then new day 25 | Stays 1 Jan, though new day 1 had a start on it. 25 Dec still charges 750. |

**Negative amounts.** `collections.signed_field_key` is set on Money in's `amount` only, and only from a v2 spec.
`validateRecord(fields, data, v, { signed })`, a new fourth argument passed through web's wrapper, lifts `minimum: 0` for that
one key, and only when the caller passes it. Other currency fields don't change (`registry/fields.ts:90`). Speech never passes
it, so `lenient` (`pipeline.ts:985`) drops the value as it drops any value its field rejects, and no negative is stored. The
prototype's form can't type a minus; a negative comes from `differentAmount`, a top-up, or Claude.

**Empty values.** No field is mandatory (`record-create.ts:28`), and dropping a value leaves a saved row. A row with no amount
counts as 0 in every figure and draws blank on Data and Home.

**Rules, each with a test in `packages/shared/test/money-*.test.ts`.**

| Rule | Test |
| --- | --- |
| Free to spend = `max(0, in − commitments) × (1 − keep)` | 3,300, 2,030, 20%: keep 254, free 1,016, 32.77 a day over 31 days |
| Daily limit = `max(0, free − spent before today) ÷ days left`; left today = limit − spent today | 796.50 before today: 219.50 over 10 days, RM 21.95; RM 9.50 today leaves RM 12.45 |
| Kept = in − commitments − spent; the bar draws `max(0, kept)` | Aina's seed: Jul 330, Aug 210, Sep 630, Oct 300 |
| Pay month runs whether or not money landed, named by the month it ends in | 28 Jun to 27 Jul is July; two pay months may share a name after a new day |
| A missing day and "Last day" | 31st in February is its last day |
| Each source has its own rows; only the starter starts a pay month | Tutoring on the 15th moves no boundary |
| Plan: next payday onward; first row can't be deleted; a fixed row can't land on another's date | Backdated `changeKeep` refused; `deleteRow` on the first refused |
| Facts can be late: wheel 4 back, 6 ahead, never before the first pay month | Commitment change from a past pay month recounts its Kept |
| Late raise: a top-up on each passed row, on that row's shown date | 3,300 to 3,800 from two paydays back: two +500 rows |
| A change slotted before a later one runs until it | "Until 25 Sep, when RM 3,800 starts"; rows after keep the later amount |
| "Already RM 3,800 on this date" | `previewChange` returns `same`; `newAmount` is a no-op |
| App rows are never edited; a one-off goes beside them | `differentAmount` got 3,100 on 3,300: a −200 row, next row still 3,300 |
| Stop: later rows stay with negative top-ups; months run on | Stop with 25 Sep as the last: −3,300 on 25 Oct's row; next pay month still starts 25 Nov |
| Move: that month only; moves the starter row, top-ups, same-date linked one-offs; prototype's bounds | 25 Oct's start moved to 28 Oct: 25 Nov stays next; lookups still use 25 Oct; "Moved from 25 Oct. Kept in Oct and Nov changed." |
| New day: this calendar month only if that source has no row this month and the date is still ahead, else next month; and a month later if that's under 15 days after its last row, whichever month that fell in | 15 Nov: new day 20 gives 20 Nov, 28 gives 28 Nov, 10 gives 10 Dec. 26 Nov, last row 25 Nov: new day 28 gives 28 Dec, and no 3-day pay month; 10 gives 10 Dec, 15 days on; 1 gives 1 Jan. 30 Nov, row that day: new day 1 gives 1 Jan, and no 1-day pay month with a second salary. |
| First month: only the share of free for the days left counts | Below |
| The reasoning in a first month | Two lines each morning, three after a spend today |
| A row with no amount counts as 0 | "Nasi lemak" with none: totals stay numbers; property test includes such rows |
| Commitments: per name, the newest row started by each payment; ended line once | "SPayLater ended 31 Jan" in the first pay month after, then nothing |
| Name clash, end-date-only | "You already have Salary…"; an Ends change applies with no wheel |
| Delete says which months recount, with Undo | `deleteRow` returns the months; `restoreRow` puts it back |

**First month.** The fixed clock hides a prototype bug. Its pool, `free × (L − ti) ÷ L`, shrinks every day, so spending to plan
lowers tomorrow. Only `setupOn` is stored, and the share is worked out from dates each time, because the pay month's length
can change:

```text
from  = max(setupOn, shown start)
pool  = free × (days from `from` to the shown end) ÷ L        never above free
limit = round(max(0, pool − spent from `from` up to yesterday) ÷ days left)
```

`free` still follows the rows. `limitOn` in a first month returns that morning's figure, not today's as the prototype does.

| Case, with free 1,016 | Result |
| --- | --- |
| Setup 15 Nov, 32.77 spent each day | RM 33 every morning |
| Setup 15 Nov, start moved to 17 Nov, today 18 Nov | Pool 1,016, RM 145 |
| Setup 15 Nov, new day 10, today 18 Nov | L 46, 25 days, RM 25 |
| Setup 1 Nov, start moved to 5 Nov, today 6 Nov | Pool 1,016, RM 53 |

**What counts as money in.** Three cases, so downtime can't drop a number and money that hasn't landed isn't spent:

1. A pay month's rows.
2. Expected rows not yet posted, due today or earlier, in any pay month.
3. All expected rows, for pay months after the current one.

An expected row due later in the current pay month shows on the calendar's Money in (`poc.html` calItems), but doesn't count until
it lands (`poc.html` incomeFor). Tests: payday 25, today 15 Nov, RM 806 spent, Tutoring RM 300 on the 20th reads income 3,300 and RM 21
a day until 20 Nov. Figures are identical before and after a tick, including with the tick committed between two reads.

**The seven rare bugs.** Today 15 Nov 2026, payday 25, unless stated. In `money-rare.test.ts`.

| # | Right behaviour | Test |
| --- | --- | --- |
| 1 | A future Change or Plan row on an old natural start belongs to its pay month, and is re-anchored. | Salary 3,800 from 25 Nov, new day 20: the 20 Nov row is 3,800. Plan 30% from 25 Nov likewise applies from 20 Nov. |
| 2 | In a first month the start can't pass the earliest Money in or Spending row that wouldn't move with it. The starter row, its top-ups and same-date linked one-offs don't count. The wheel stops there; the engine refuses past it. | First month from 25 Oct, Bonus 300 on 28 Oct: move to 30 Oct refused, move to 28 Oct saved, Money in includes 300. |
| 3 | Removing from F ends the row at F−1 and deletes later rows of that name, in one transaction. | Rent 750 and Rent 800 from 1 Jan, removed from 25 Nov: 750 until 24 Nov, no Rent in Dec or Jan. |
| 4 | After the whole edit, `until ≥ from` on every row, or the whole edit is refused: "It can't end before it starts." The wheel stops at the earliest `until`. | Rent 800 with Ends 30 Nov, from 25 Dec: nothing written. From 25 Nov: From 25 Nov, Until 30 Nov. |
| 5 | A `paydays` entry carries the `sourceId` that added it; `removeSource` drops it and restores its `anchors`. | Stop Salary, add a source on the 10th from 1 Dec, remove it: natural starts equal the pre-add ones, next 25 Nov. |
| 6 | Follows from re-anchoring: a Plan row on a natural start moves with it, so Fix finds its pay month. | Plan 30% from 25 Jan, new day 20: From 20 Jan. Fix to 40%: still 20 Jan, same `pm`. |
| 7 | The old figure is the first step. The wheel starts at the source's start, and that date replaces the first step. | Tutoring 300 from 1 Jan on the 28th, New amount 400: tally RM 300 → RM 400, first row 28 Jan at 400, nothing before January. |

**Property test.** Seeded command sequences over three years on a daily clock: pay months with no gaps, one repeat row per
natural date, `net = step` on each, daily ticks equal one catch-up, app-row amounts never change, pool never above free.

**The prototype doesn't decide these.** This design takes the default shown, and each is one rule to change.

| Case | Default |
| --- | --- |
| When a row lands | First tick after local midnight. Its 09:00 is sample data. |
| Bug 2's fix | Cap the wheel rather than count a row with no calendar cell. It matches Money in's date floor. |
| How early pay month 0 reaches | Cards back to the first pay month and the When wheel 4 back, as its code does. Money in's form floors at pay month 0's shown start. The move wheel keeps the prototype's lower bound. |
| A spend said for a day before setup, in the first month | Counts in Spent and Kept, not the limit |
| A row said for a day before the first pay month ("last month", on day one) | Saved and shown in Data. Counts in no pay month, since none exists. |
| A future-dated row from speech or Claude | Saved and counted by its date. "Today or earlier" is the form's rule. |
| "Got 300 for tutoring" or "salary masuk" for a source the app already adds | Filed as a typed row, so it counts twice. Listed as a risk. |
| A value speech gets wrong | Dropped as `lenient` drops it, leaving a row with no amount, not a held "Add details" |
| When a new day first lands, if that source already landed this month | Next month. The prototype's rule has only run at 15 Nov; on a real clock it gives Salary a 3-day pay month at RM 339 a day. It differs from the prototype only for a side source that landed earlier that month. |
| When a new day first lands, if that's days after that source's last row in an earlier month | A month later, under 15 days after that row or a row owed. Half a month is the threshold, and it's one constant. Going from the 25th to the 1st on 26 Nov otherwise gives a 6-day pay month and a second salary. The prototype's clock can't reach this: on 15 Nov the nearest is 16 days after 31 Oct. A source with no row yet isn't held back, so a new job's first pay still comes when it's due. |
| A re-anchor that would pass the row's Until | The row keeps its dates |
| A re-anchor that would land on or pass a typed row of its name | The row keeps its dates, so which of them counts doesn't change |
| Changing a new day that hasn't landed | It's replaced, and what was there before it goes where the next change alone would take it. Landed goes by where its month shows, so a month moved earlier can have landed before its natural date. Going back to the old day leaves no entry, unless that date has gone, and then it waits for the next one. |
| A From on a natural date already passed, in a month moved later that hasn't begun | It stays, since what's on it has happened. It still counts from that pay month's new start. A From on where the month shows is ahead, and moves. |
| A new starter while a stopped Salary's new day hasn't landed | The new starter's day wins. Removing it brings that day back. |
| A side source's new day, with a row due but not added yet | The row goes in first, on its old day, and counts as having landed |
| Stopping a source that never came in, or removing one that did | Refused in words, each pointing at the other |
| Add another's upper limit | RM 100,000 a month, as New amount has. The prototype sets none. |
| How far ahead Add another's From can be | Up to 9998-12-31, as a period's end. Past that the dates leave four digits and no longer sort. |
| Future moved months after adding then removing a new starter | Stay dropped, as the prototype drops them on add |
| "Added by" on Claude's rows | You. The prototype has only App and You. |
| Claude's, table-full and held Notification words | "Claude changed Rent"; "Money in is full. Salary wasn't added."; "Salary wasn't added. We'll try again." |
| Notifications beside captures | App rows by their live date, as the prototype lists them, so a top-up sits at its payday. Claude's lines and captures by when they happened. |
| How long a row's tint lasts | No tint (board round 94): it opens into place or rises in once, within 10 seconds of the save |
| Settings rows the prototype doesn't show | Keep delete and rename, hide column tools |
| What Keep can be set to | Any whole percent from 0 to 100. The prototype's screen offers 10 to 40, and Claude isn't held to those. |
| Fixing a Plan row that has started, with a new date | Refused: "That row has started, so only its share can change." The prototype only offers the wheel on a row that hasn't. |
| Removing a name on the date a row of it starts | That row goes, and the one before ends the day before. The prototype leaves a row that ends before it starts, which bug 4 refuses. |
| Ongoing on a changed row, when the row it follows has an end | Ongoing, as she said. The prototype gives the new row that old end. |
| An end on a name that wasn't on the list, on a date with a row of it | The row takes the end. The prototype drops it. |
| Two rows of a name on one date | A change on that date replaces the row. A fix or an Undo onto it is refused: "That date already has a row." A fix that leaves a row's name and date alone is allowed. Two that would re-anchor onto one date: the nearer takes it, or else the later, and the other keeps its dates. That goes for a row going back to where it was too, and a row already on the date keeps it. |
| A row going back when the change that moved it goes, with a typed row of its name in between | It goes back, as undoing that change says, so which of them counts can change. It never lands on the typed row's date. |
| A commitment's new day, on the other side of the payday from its old one | It leaves once a pay month. A row stops paying once a newer row of its name has started by that payment, whatever day each is on, so removing or ending the name stops it too. This departs from the prototype's code, not its rule: `commitEvents` only compares rows within one calendar month and range, so Rent moved from the 1st to the 28th pays on 28 Nov and 1 Dec, and goes on after it's removed. A name whose rows share a day reads as it does there. |
| An older row's own Until, once a newer row of its name has started | It says nothing, as a name's end is its newest row's, so an ended line shows once. This departs from the prototype's `endedIn`, where a name changed and then removed says it ended twice, as does a name that keeps its end on a new day. |
| A From a person fixes | Forgets what a payday change remembered about that row, so removing the change leaves it. A date on a start still means that pay month to the next change. |
| An Until set after a new day moved a row, when that new day goes | The row keeps its dates, as a re-anchor past its Until does. |
| Undo on a row the trash has let go | Refused: "That row can't come back now." |
| Connect Claude on a read-only connection, or several | Read-only says "Claude can read your Expenses". Several: Disconnect opens Connected AIs. |
| A row's check and capture-follow on old apps' Home | Both stay, decision 3 |
| What stops the first pay month's start, besides a row in it | A side source's row due but not added yet, as it already counts. A row from before the start stops nothing, because it has no pay month to lose. |
| Bug 2 once later pay months exist | It still holds. Past pay month 0's start a row has no earlier month to fall into, whichever month is under way. |
| Which months' starts can move | Every calendar page: back to the first pay month and 6 ahead, as its code does. A date the month is already on writes nothing, whenever it's asked. |
| What "What did you get?" can say | RM 0 to RM 999,999, the field's six figures. Claude can say sen. |
| Who hears about a one-off beside a row | A person's posts no Notification, as a typed row posts none. Claude's posts "Claude changed Salary". |
| Removing a name on a date it isn't running on, with a row of it still to start | "Already like this on this date" with Save off, as the prototype says. Claude has no wheel, so its save goes through, and bug 3 takes that row. |
| A new starter backdated over a moved month | Its row lands where that month shows, as its later rows do. The prototype leaves it on the natural date, in the month before. |
| A save on facts that already fail the audit | Refused if they'd still fail after it: "That would leave your numbers wrong, so nothing changed." A save that puts them right goes through, and asking for what's already so still writes nothing. |
| What the audit doesn't fail | Two rows of a name on one date, and a move on a date no pay month starts on. Neither changes a figure, so neither holds a Salary back. The commands still can't make either. |

## 5. Write rules

**The policy.** `packages/shared/src/records/write-policy.ts`, pure, so the phone reads it too:

```ts
decide({ policy, origin, actor, op }): { ok: true; signed: boolean } | { ok: false; reason: string }
// policy: "open" | "locked"; origin: "person" | "app"; actor: "person" | "speech" | "claude" | "app"
// op: "insert" | "edit" | "delete" | "moveTable" | "moveDate"
```

| Actor | Open table, typed row | Open table, app row | Locked table |
| --- | --- | --- | --- |
| speech (capture, `log_entry`, `confirmCapture`, voice agent) | insert, edit, delete, move table | refused | refused, and hidden from its table list |
| person | insert, edit, delete, move table | refused; the calendar's `moveStart` only | refused; Fix, Delete and Change your numbers run as commands |
| claude | insert, edit, delete, move table | refused; a date-only `update_entry` on a starter row maps to `moveStart` | `add_entry`, `update_entry`, `delete_entry` map to commands |
| app | insert | insert, `moveDate` | applies command effects |

Commands check their human actor, then apply effects as actor `app`. So locked rows have one writer, and the actor is
recorded on the notice. Then the engine's checks hold everyone to the domain rules: Plan backdating, first Plan row, date
floors. `signed` is false for speech.

**Moving a row to another table.** `PATCH /api/records/[id]` with `collectionId`, as To-do's drawer moves a to-do from Work
to Personal: the target must be another table of the row's own app, else "An entry moves only to another table of its
app.", and `decide` must allow "moveTable" on both tables. The row becomes what the voice agent's move makes of it too
(`records/move.ts` movedRow): its values remapped onto the new table's fields, the patch, in those fields, over them,
and the new table's add-form defaults for what's still empty. A Work to-do going to Personal loses its type, a Personal
one going to Work is a Task, whether the drawer or speech moves it. One write keeps the row's id, origin and when it was
added (`writeRecords`' `moveTable`, the voice agent's move too): the capture that saved it follows it, and a one-off is
untied from the app row it sat beside.

**The one writer.** `src/lib/record-write.ts`: `writeRecords(tx, { tenantId }, op)`, with who is writing set once by the
transaction's `withTenant(id, fn, { actor })`, and ops `insert`, `patch`,
`trash`, `restore`, `moveTable`, `silentPatch`, `stripField`. It replaces `record-create.ts:40`, `record-change.ts:43`,
`record-trash.ts:24,51`, `pipeline.ts:1099,1300`, `agent/db/write.ts:118,256,313-314`, `ingest/locate.ts:64` and
`schema-edit.ts:271`.

- PR 6 only moves the writes, so the existing functions keep their signatures and wrap it.
- PR 7 adds a required `actor` to `createRecord`, `changeRecord`, `trashRecords` and `restoreRecords`, with each caller passing
  its own. One function serves several actors, and nothing else says who is calling.
- Speech validates only the keys it changes and keeps stored values, so a voice rename can't erase a −200.
- A source test fails on any other write to `t.records`, or raw `update records`, `insert into records` or
  `delete from records`, in `src` or `agent`, leaving out `agent/tests`.

**The backstop.** `withTenant(id, fn, { actor })` sets `app.write_actor` transaction-locally. Trigger `records_write_guard`,
BEFORE each row on every role:

1. `pg_trigger_depth() > 1`: pass. FK cascades from app and account delete run nested.
2. No actor counts as speech.
3. `source` can't change. `source = 'app'` only from actor `app`.
4. Locked table: actor `app` only.
5. App row on an open table: no delete. Update only by actor `app`, and only when `NEW.data - date_key = OLD.data - date_key`.
   Rule 4 settles a locked table's rows, so `fixCommitment` and `deleteRow` can write them whatever their `source`.
6. Speech: refused when `signed_field_key`'s new value is negative and differs from the old one, so it can edit another field
   of a typed negative row.

Trigger `fields_guard` refuses column changes when `schema_locked`, with the same depth pass, and lets actor `app` through, so
Setup can insert its tables' fields. `schema-edit.ts` refuses in words before any model call, and `record-limits.ts` maps the
constraint, so an older build gets words, not a 500. They raise `check_violation` with their own constraint names, as the limit
triggers do. They stop forgetful code, not malicious SQL.

**Row origin.** `origin = source === 'app' ? 'app' : 'person'`. `source` is already free text with no contract limit
(`TableRow.source: string`), and trash copies it. "Added by" is a meta column from it, not a field, so nothing can forge it,
capture doesn't see it, and it uses no column of the 10.

**Date moves.** `moveStart` is the only path. It writes `data.date`, so `occurred_at` and `updated_at` follow, and it keeps
`natural`. The trigger's rule 5 lets nothing else through.

**Last edited.** `records.updated_at`. Nothing reads it for display today, and trash already keeps it. `patch` moves it only
when a stored value differs. `silentPatch` (location fill) and `stripField` (column removal) leave it. `TableRow` gains
`updatedAt`. A no-op PATCH leaves it alone.

**Capture.**

- Filter inside `captureScopes` (`src/lib/ingest/plan.ts:233`), which covers both call sites, `pipeline.ts:515` and `:537`.
- Filter `places` (`capture-jobs.ts:325`).
- `confirmCapture` refuses a locked target in words (`pipeline.ts:1238`).
- `log_entry` is actor speech with no extra code, because it calls `runCapture`.
- Locks are fixed at adoption, so the 45 s schema cache is safe.

**The undeployed voice agent.** `agent/db/schema.ts:32` filters its list. `agent/db/write.ts` writes through the module as
speech. A move's target must be open. The trigger covers it either way.

**MCP.**

- `add_entry`, `update_entry` and `delete_entry` are actor claude. On locked tables they map to commands.
- App rows are refused with a way forward: "The app added this row. Add a one-off beside it, or use change_numbers."
- New tool `change_numbers` carries the command union. Existing tools can't say New amount, New day or Stop, and the Connect
  sheet promises Claude can change the numbers.
- `describe_app` says which tables are locked.
- On apps whose `config.engine` is present, each change posts a notice in the same transaction. Gym and To-do have a `config`
  for `layout`, and post nothing.

## 6. The scheduled job

`startMoneyTick()` from `src/instrumentation.ts`, in `src/lib/money/tick.ts`. Its own gate, `MONEY_TICK_DISABLED`, separate
from `CAPTURE_JOBS_DISABLED`. First run 5 s after boot, then every 60 s, on unref'd timers. It runs inside today's one web
service, with no new service and no change to `railway.json`.

**Scan.** Owner connection, as the capture sweep does: `next_due <= localDate(APP_TZ)`, not held or past `retry_at`, oldest first.

**Then a loop, one transaction per payday,** in `withTenant` as actor `app`. Nothing carries over between iterations:

1. `pg_try_advisory_xact_lock` on the app. Busy means skip until the next tick. Transaction-local, so safe under PgBouncer and
   any replica count (`pipeline.ts:1168` is the precedent). Commands take the same lock, waiting.
2. Re-read facts and `audit`.
3. Post exactly one row, dated `shown(natural)`, with its posting, its notice and the cursor forward.
4. Commit, and start again at 1 for the next payday, oldest first, until caught up.

A command landing between two paydays is seen by the next iteration. Test: a `stopSource` and a `moveStart` injected between
two catch-up transactions.

- **Stored due state.** `next_natural` is identity; `next_due` is where it lands. `moveStart` changes only `next_due`.
- **Idempotency.** The cursor, plus the partial unique on `(source_id, natural)`. The row's id is random, so a trash restore
  can't collide. App rows can't reach the trash. Moves never touch `natural`.
- **One timezone.** `APP_TZ`, like every other date in the app.
- **Table full.** Roll back, set `held_reason = 'table_full'`, `retry_at` an hour on, and post one notice with a dedupe key.
  The retry resumes oldest first with natural dates, and expected rows keep the figures right meanwhile.
- **Audit failure.** Set `held_reason = 'audit_failed'`, `retry_at` an hour on, log it, and post one `source_held` notice, so
  nothing builds on a wrong number. The retry and every command re-audit it, and a pass clears the hold. Test: a held source
  catches up oldest first once fixed.
- **Other errors.** Back off through `attempts` and `retry_at`.

**Notifications.** `notices(id, tenant_id, app_id, kind, payload jsonb, record_id, actor, dedupe_key, created_at)`, RLS, kinds
`row_added`, `top_up_added`, `claude_changed`, `source_held`, written in the writer's transaction, and since the
notification rules (2026-11-10, [notifications.md](notifications.md)) `reminder` and `threshold`, written once each by
their dedupe key by the rules' own scheduled job (`src/lib/notify/tick.ts`, `NOTIFY_TICK_DISABLED`), capped and never in
quiet hours. Words go in
`packages/shared/src/logs/notification.ts`; app-row lines follow `poc.html` SCREENS.notifications. New `GET /api/notifications` merges notices
with `captureLog` by keyset on `(shown_at, id)`. For `row_added` and `top_up_added`, `shown_at` and the date shown come from the
live row through `record_id`, so a moved row's line follows the move. Everything else uses `created_at`. `/api/captures` stays
unchanged for old builds. The new route needs its row in `docs/architecture/mobile.md`, because
`agent/tests/mobile-routes.test.ts` checks that table.

## 7. Setup to app

`POST /api/templates/[slug]/setup { answers, clientKey }`.

- Shared `checkAnswers(spec.setup, answers)`: each step's own rules (at least RM 500, at most RM 100,000, a valid day, names
  unique), then `setup.checks` (left above 0).
- One `withTenant` transaction as actor `app`, through a `tx` variant of `applyBlueprint` (`src/lib/ai/blueprint.ts:88`, which
  opens its own today): the app with `template_slug`, `template_revision` and `config`; tables with their rules; components with
  `$answers` filled in; `setup.writes`. With an engine, also `engine_state`, the source and its first step, one Salary row dated
  her last payday with its posting and notice, and `next_due`.
- `invalidateTenantSchema` runs after commit (nothing counts adoptions since round 93).
- A replayed `clientKey` returns the same app, by a partial unique on `(tenant_id, client_key)`.
- One app per template (the owner's decisions of 2026-11-04 for Expenses and 2026-11-06 for To-do), set up or adopted. A
  tenant that already has an app made from the template is refused with 409 "You already have Expenses. Open it from
  Home." and that app's `slug`, under a lock per tenant and template, so a deep link or a second Start makes no "Expenses
  2" (`madeFrom`, `src/lib/templates/templates.ts`). "Made from it" means the app carries the template's slug and, for a
  template with setup, `setup` in its `config` and, with an engine, `engine_state`: an app adopted from the old Finance
  template of the same slug has neither, so its owner can still set Expenses up. `GET /api/templates/[slug]` names that
  app as `yours`, and the template's page then reads "Open Expenses" or "Open To-do". Once the app is deleted, the
  template can be used again.
- An injected failure at each step leaves nothing behind.
- `/adopt` stays for templates with no `setup`, To-do among them, and answers a second adoption as setup does: 409 with
  the app's `slug`. On one with `setup` it returns 400 worded by `x-client`: "Update Storelah to start this template" for a
  phone, the notice in decision 1 for web.

**First month.** `firstStart` is her last payday and `setupOn` is today. `pm` 0 is the first pay month, and its start can later
move, as section 4 says. No earlier rows, months or Kept exist. The Ready screen's figure comes from the same engine on the
phone, and the server recomputes it.

## 8. Build order after #79

Each PR stacks on the one before. Rows 1 to 10 were one PR each. From row 11 the rows are built as combined PRs: 11-12,
13-15, 16-19, 20-24, 25-28, 29-30, 31-34 and 35-37, each running the gates of all its rows once at the end. One final
audit of the whole stack replaces the two clean reviews per PR. All heavy jobs run one at a time, with one simulator.

| Gate | Command |
| --- | --- |
| shared | `pnpm -F @storelah/shared typecheck`, `lint`, `test` |
| checks | `pnpm exec next typegen && pnpm typecheck && pnpm lint && pnpm build` |
| agent | Fresh PG17 on 5499: `pnpm db:migrate && pnpm agent:test && pnpm db:check-isolation` |
| upgrade | `.github/workflows/tests.yml:91-149`: `scripts/migrate-folder.ts` from the base, its inserts, `pnpm release` twice. From PR 7, also insert an app, table, fields, rows and a trashed row before migrating, then edit, trash, restore, remove a column and delete the app after. |
| drizzle | `pnpm db:generate` writes nothing |
| smoke | `pnpm smoke:mobile` |
| mobile | `CI=1 sh apps/mobile/scripts/gates.sh` |
| sim | One simulator, screenshot beside `poc.html`, with `scripts/seed-expenses-sample.ts` (PR 19) and non-production `MONEY_TODAY=2026-11-15` |

`checks` runs on every PR. A PR touching `packages/shared` also runs `shared` and `mobile`, as `mobile.yml` does. The Verify
column lists the rest. `apps.config` arrives in PR 10, and adoption starts writing it in PR 14.

| # | Scope | Main files | Migration | Tests | Verify |
| --- | --- | --- | --- | --- | --- |
| 1 | Four tables | `domain/limits.ts`, `data-model.md`, `shared/test/domain.test.ts`, `PROMPTS-BUILD-CHAT/README.md`. `spec.ts:86`, `rules.ts:45`, `structure.ts:32`, `blueprint.ts:72` and both prompts read the constant. | 0014: `collections_limit` | Four allowed, fifth refused by app and trigger | agent upgrade |
| 2 | Money: calendar, values | `money/{ymd,calendar,schedule,values}.ts` | | Golden figures, naming, first month, three money-in cases, no amount | shared |
| 3 | Money: sources | `money/commands.ts`: `newAmount`, `newDay`, `stopSource`, `removeSource`, `addSource` | | Bugs 1, 5, 7; re-anchoring; new day in a landed month | shared |
| 4 | Money: commitments, Plan | `commands.ts`: `changeCommitments`, `changeEnds`, `changeKeep`, `fixCommitment`, `fixPlan`, `deleteRow`, `restoreRow` | | Bugs 3, 4, 6 | shared |
| 5 | Money: move, audit | `commands.ts`: `moveStart`, `differentAmount`, `previewChange`; `money/audit.ts` | | Bug 2, property test | shared |
| 6 | One writer, no new rules | `src/lib/record-write.ts`, all listed sites, `TableRow.updatedAt` | | One-writer source test; no-op PATCH, locate and column removal keep `updated_at` | agent smoke |
| 7 | Policy, actor, guards | `records/write-policy.ts`, `db/client.ts`, `record-{create,change,trash}.ts`, record routes, `mcp/write-tools.ts`, `agent/db/write.ts`, `schema-edit.ts`, `record-limits.ts`, `wireCollection`, contracts | 0015: `collections` columns, both guards | Actor matrix on Postgres, direct SQL refused, app and account delete pass with a locked table that has fields, older build's column calls refused in words | agent upgrade drizzle smoke |
| 8 | Capture paths | `ingest/plan.ts`, `capture-jobs.ts`, `pipeline.ts`, `agent/db/*` | | Locked table never filed or confirmed; agent's list and move; a voice rename keeps a −200 | agent |
| 9 | Signed amounts | `registry/fields.ts`, `registry/validate.ts` and its web wrapper | | Speech's minus stores no negative, speech edits another field of a negative row, Ajv parity | agent |
| 10 | Money storage, numbers route | `src/lib/money/store.ts`, `numbers` and `money` routes, `withTenant` isolation, contracts, `mobile.md`, an engine app fixture | 0016: `repeat_sources`, `repeat_postings`, `notices`, `apps.engine_state`, `apps.config` | Replay, concurrent commands, isolation, repeatable read, one-off delete and date edit | agent upgrade drizzle smoke |
| 11 | The tick, Notifications feed | `src/lib/money/tick.ts`, `instrumentation.ts`, `api/notifications`, `logs/notification.ts` | | Two racing ticks, catch-up with injected commands, move then tick, restore, full table, held then fixed, figures before and after, live-row dates | agent smoke |
| 12 | MCP | `mcp/write-tools.ts`, `change_numbers`, `mcp.md` | | Locked rows within rules, app rows refused, off-start From refused, notices on engine apps only, `log_entry` can't reach locked | agent |
| 13 | Spec v2 | `templates/spec.ts`, `toBlueprint` throw, `lintPage`, Gym and To-do v2, Expenses v2 fixture with tables, setup, engine and forms only, not seeded | | Old specs snapshot, migrate before check, locked with no engine refused, the fixture's `day` passes the seed path | agent smoke |
| 14 | Adoption link, `layout.fixed` | `templates/templates.ts`, `wireApp`, contracts, `api/build/route.ts`, `views`, `views/design`, `components/[id]`, `components/order`, field, `spec` and `POST /api/templates` routes | 0017: `template_slug`, `template_revision`, `client_key` | One refusal test per route, a saved conversation's slug refused | agent upgrade drizzle smoke |
| 15 | Setup route | `templates/setup.ts`, `ai/blueprint.ts`, `setup` route | | Injected failure, replay, first month, a no-engine setup that sets Gym's `cost` | agent smoke |
| 16 | Blocks: vocabulary | `registry/types/blocks.ts`, `blocks/{catalogue,check,bind}.ts`, `TEMPLATE_COMPONENT_TYPES`, `apps/mobile/src/renderer/views/blocks.tsx` drawing `summary` only, as `VIEWS` needs a view | | Three cards and fixtures pass, money rule refusals, `checkPage`, Expenses fixture gains its cards | shared mobile |
| 17 | Blocks: reads | `records.ts`, `component-data.ts`, web `Renderer.tsx`, data route `?page` and `?surface` | | Fixtures match their widgets, trend and 30 visits included; tick between reads | agent smoke |
| 18 | Blocks: web, previews | web `views/blocks.tsx`, `preview-data.ts`, `templates` route, `component-registry.md` | | Preview matches Postgres; `x-catalogue` hides a template after the cache | agent smoke |
| 19 | Sample and clock | `scripts/seed-expenses-sample.ts` behind `local-only.ts`, through the setup route as the tenant's draft; one server clock read by `overviewData`, `appBundleResponse`, the money route and the tick; `mobile-e2e-seed.ts` | | `MONEY_TODAY` refused in production | agent smoke |
| 20 | Pager alone | `ui/Pager.tsx` on a fixture screen | | Jest | mobile, device |
| 21 | Mobile runtime | `renderer/tree/*` (bind, actions, store, `card`, `stack`, `row`, `text`), `views/blocks.tsx`, `Renderer.tsx` (`stacksCards` true for `blocks`, `canEdit` false under `layout.fixed`), `AppPage.tsx`, `queries/data.ts`, `no-hex` `DIRS` | | Jest on bind, unknown block, unknown action, `scrollTo` | mobile sim |
| 22 | Daily spending | `renderer/tree/{title,reveal,lines,figure,meter,pager,dayColumns}.tsx`; the sky look's `--color-*` tokens in `tokens.css` and `theme/tokens.ts`: `--b1` to `--b5` with dark values, `--paper*`, `--new`, the sign colours | | Jest, first month's lines | mobile sim |
| 23 | Calendar, `Spent ›` | `renderer/tree/{payCalendar,dayCards,limitBar,monthHeader,note,keyRows}.tsx`. The pill is inert until PR 30. | | Jest, target page fetched before the glide | mobile sim |
| 24 | Salary breakdown, eye | `renderer/tree/{hiddenAmount,stackedBar,ring}.tsx` | | Jest | mobile sim |
| 25 | Home: one pager | `features/home/HomeScreen.tsx` swaps `Gesture.Pan` for `Pager`, no visible change | | `__tests__/home/*` unchanged | mobile sim |
| 26 | Home: header, cards | `HomeScreen.tsx`, `TopSheet.tsx`, `AppSwitcher.tsx`, `today.ts`, `glance.ts`, `?surface=home`, `config.home.order` | | Jest; Gym and To-do keep their cards | mobile sim |
| 27 | Home: Entries half | `TodayCard.tsx`, `today.ts`, `__tests__/home/*`, `.maestro/home.yaml`; replaced components go | | Jest; `home.yaml`; old apps keep the check and capture-follow | mobile sim |
| 28 | Dock rules | `features/shell/FloatingTabBar.tsx`, `app/(tabs)/_layout.tsx` | | Jest for where the dock shows | mobile sim |
| 29 | Template page, setup runner | `features/templates/{TemplateDetail,TemplateActions}.tsx`, `features/build/{Preview,Pick}.tsx`, `features/setup/*`, `no-hex` `DIRS` | | Maestro subset | mobile sim |
| 30 | Change flows, start wheel | `features/numbers/*`, a deep link in E2E builds only until PRs 31 and 33 add the way in, the pill's sheet, `no-hex` `DIRS` | | Maestro subset, wheel bounds | mobile sim |
| 31 | Data | A new Expenses Data view beside `renderer/blocks/DataGrid.tsx`, `features/app/DataTables.tsx`, rows route `?q` and date order | | Maestro subset; apps with no `data` keep today's grid | mobile sim |
| 32 | Drawers | `features/record/RecordSheet.tsx` and fixed sheets | | Maestro subset, "Taken off", tint | mobile sim |
| 33 | Settings, Connect Claude | `features/structure/*`, `features/app/AppPage.tsx`, the Connect sheet on `useConnections` | | Maestro subset | mobile sim |
| 34 | Notifications | `features/logs/LogsFeed.tsx` | | Maestro subset | mobile sim |
| 35 | Native mic | `features/capture/GlassOrb.tsx`, `features/shell/StaticOrb.tsx`. No native rebuild, because Skia is already linked. | | | mobile, device |
| 36 | Web and build paths | `templates/[slug]/TemplateActions.tsx`, `TemplatePreviewSheet.tsx`, web `DataTables.tsx` | | Notice shown, Add hidden on locked, app rows read-only | smoke |
| 37 | Publish Expenses | `src/lib/templates/defaults.ts`, Gym's `home`, tests that assert the old spec, `agent/tests/build-chat-base.test.ts`, `.maestro/*`, docs. `seed-widget-samples.ts` and `mobile-e2e-seed.ts` adopt Expenses through setup instead of `toBlueprint`. | | Full Maestro | agent upgrade sim |

PR 37 merges last, because `templates:seed` rewrites defaults by slug on every deploy.

**What it replaces from PR #78, in `defaults.ts`:** `FINANCE_BUDGET` (`:288`, `:341`), the four Expenses cards and their "no
daily allowance" comment (`:332-351`), `owed`, `owed_by`, `note`, the Bills and Family categories, the `All spending` columns,
and the story and seven examples (`:295-297`). `component-registry.md:86`'s sentence on Expenses' budget goes too. Gym, To-do,
the widget kinds and the `story` and `examples` columns stay. `rank` loses its only user and stays.

The published spec lives in `packages/shared/src/templates/expenses.ts`, because this package's tests and the phone's read it
too, and `defaults.ts` publishes it with Aina's facts (`expenses-sample.ts`) as its `preview`.

## 9. Risks and founder decisions

**Risks.**

- **Engine mismodel.** Built first, on figures from the running prototype, with a property test.
- **The mic.** The lens bends only its own sphere (`poc.html` `.orb .lens`), through an `feDisplacementMap` at scales 19,
  20 and 22 per channel (`poc.html` `#liquid`). That isn't the backdrop displacement `working-notes.md` bans. The installed
  Skia has the same filter: one static `Skia.ImageFilter.MakeDisplacementMap` per channel from the prototype's PNG, with
  `MakeColorFilter` and `MakeBlend` in screen mode. Only the bars under it change per frame. A `RuntimeShader` filter can't sample
  a second image, so `MakeRuntimeShaderWithChildren` is the fallback. Only a device shows how close it gets and what it costs.
- **Pagers on Hermes.** Height easing may stutter. PR 20 proves it alone on a device before anything else builds on it.
- **Block creep.** Closed schemas refuse style keys. A block request needs a review.
- **Speech's sign errors and repeats.** "Unpaid leave 200" may file as +200, and "Got 300 for tutoring" for a source the app
  already adds counts twice. Rules can't see either.
- **An in-process timer.** Downtime delays rows but not figures. Live replica count is unknown, and the locks don't depend
  on it.
- **Guard cost.** One collection lookup per row written, beside `records_count_insert`'s own. Old apps stay on open tables and
  pass at once.
- **Stack length.** 37 PRs is many, but each is reviewable, and PRs 2-5, 20 and 35 stand alone.
- **Unknown:** whether phone builds are in users' hands, and whether CI billing is fixed. Older builds lose nothing they have,
  and gates run locally either way.

**Decisions for the founder.** The build goes ahead on the recommendations below; the founder hasn't confirmed them yet.

1. **Starting Expenses on web.** Web has no setup and no desktop design exists. Show "Set this up in the Storelah app", or
   build a plain web form from the same steps? **Recommend the notice.** The form can come later from the same config, but
   until then a web-only person can't start Expenses.
2. **Setup's first screens.** The prototype opens on Aina's RM 3,300 and six commitments, because it has only her data. Start
   empty, or with those as examples? **Recommend empty**, with Keep at 20%.
3. **Old apps on Home.** There's one Home and it pages every app, while old apps are meant to be untouched. **Recommend the
   new shell for every app**, with old apps keeping their own cards and rows, ticking a row off where its table can, and Home
   following a filed capture with its landing flight, on every app. The prototype simulates no speech, so it decides neither. The
   alternative is maintaining two Homes.

## 10. Expenses only (2026-11-03)

The founder's decision: build template by template, on things people will use, one at a time. Only templates Storelah
has verified are offered: Expenses (slug `personal-finance`), and since 2026-11-06 To-do (slug `todo`, section 11).

- **The gallery's entries.** `DEFAULT_TEMPLATES` (`src/lib/templates/defaults.ts`) and `FEATURED_TEMPLATE_SLUGS` hold
  Expenses, then To-do. `scripts/templates-seed.ts` upserts them, then takes every published row with no tenant and a slug not in
  `DEFAULT_TEMPLATES` back to draft, the status a template off the gallery has, and logs each. Nothing else writes rows with
  no tenant (`app_user` can't), so that is exactly the templates Storelah stopped shipping. It never deletes a row, keeps
  each spec and adoption count, and a second run changes nothing.
- **Storelah's rows only.** `listPublished`, `listPublishedDetails`, `getTemplate`, `adoptTemplate` and setup read only
  published rows with no tenant. A template someone published keeps its row and is no longer listed, opened or adopted;
  `GET /api/templates` sends `mine` empty. People no longer publish: `POST /api/templates`, `/publish` and `/unpublish`
  answer 410 for everyone, in words. A link to a template that is gone answers 404 "That template is no longer available."
- **No Build.** Templates replace building an app by chat. `/build` redirects to `/templates`; the "+" (web: "New app") opens
  the gallery; Chats and the AI card designer ("What do you want to see?") are gone. `/api/build`, `/api/conversations`,
  `/api/models`, `/api/apps/generate` and `/api/apps/[slug]/views/design` answer 410 "Building an app by chat has ended.
  Start from a template." (`src/lib/ended.ts`). The AI that files what people say or capture (ingest, capture, voice) is a
  different thing and stays. Saved chats stay in `conversations`; nothing reads them.
- **Old apps keep working.** An app never reads its template again (`templateSlug` is a link only), so every app made from
  a removed template still opens, reads its Data and draws its Settings, and every widget kind, renderer and route they use
  stays. Their specs live on, for the tests, seeds and Maestro flows only, in `agent/tests/fixtures/templates.ts`, which app
  code and the release path never import. `agent/tests/template-adoption.test.ts` proves the seed and the reads on Postgres.
- **One Home on the phone.** The apps grid that Apps pushed over Home is gone (`docs/architecture/mobile.md`, "One Home,
  templates only"). The web keeps its Apps page.
- **Commitments keep their real dates.** The owner's decision of 2026-11-04: a commitment lands on its own day, so rent on
  the 30th with payday on the last day gives pay months with none and then two. That is right; don't "fix" it.

## 11. To-do (2026-11-06)

The second verified template ([its design](../design/todo-template/README.md), the To-do of the same `poc.html`): Lim's
two lists, Work and Personal, each to-do on its day. Its spec is `packages/shared/src/templates/todo.ts`, its sample
`todo-sample.ts` (the prototype's `TD_SEED`, counted from any today), published from `defaults.ts` with Lim's week around
15 November as its `preview`.

- **No setup, no engine, one per account.** "Use this template" adopts it as it is, on the phone and on the web, and a
  second adoption answers 409 with the app's slug (section 7). Its layout is fixed: Settings and Connect Claude on its app
  page, as Expenses has, and no column editing, as the cards lean on each list's date, time and priority.
- **Two open tables** (`layout.lists`, in order): Work and Personal, each what, date, time, done, notes and priority.
  `date` defaults to today (`defaultNow`), so a to-do said with no day is today's and only the drawer's "No date"
  leaves one undated; `time` is wall-clock "HH:MM" text. Priority (revision 9, round 51) is a select of Low, Normal and
  High, Normal by the add form's default; it replaced Work's type (Meeting, Email, Task, Idea, Task by default), which an
  app from before revision 9 still keeps, with its values, shown nowhere (section 3, "Revision 9").
- **The week** (`week`, first on Home): weeks two back to four ahead; `weekTiles` and `dayList` over a `days` read of each
  list for the page, timed first, today picked and folded (`dayOpen` false). Over its card, on the app page and on Home,
  the summary (`dueSentence`, catalogue 5, `optional`): "You have 1 overdue item and 4 due today.", each count
  a button that shows its set in the week's fold (the text state `set`, read by `weekTiles` and `dayList` too); on Home it
  opens the app page with that set shown. A set is one `rows` read of each list: overdue is still to do and dated before
  today (`preset: "today"`, `offset: -1`, `upTo`); today (`preset: "today"`), tomorrow (`offset: 1`) and the rest of this
  week after tomorrow (`preset: "week"`, `fromToday: 2`) are the `soon` sets, of which the summary says the first with
  any left, else "You're all caught up this week." in green. Each sends its 24 soonest and how many match (`count`), so
  the summary counts them all and the fold lists them by day (a one-day set with no day over it), a list cut short
  ending "and N more in Data". A `value` count of each list from today on with no end (`ahead`) tells "caught up" from
  "Nothing coming up". Home's batch reads them all. That makes the week's fourteen reads, the most a card has. **The month** (`month`, the app page only): the month before to two ahead; its header
  shows the date picked large (`monthHeader` `size: "day"`, `pick`), `monthGrid` draws the lists' key under the grid
  (`key`), and `listCards` the date's lists, over the same reads for the month. Every read asks `date` `not_empty`, because an undated row's
  `occurred_at` falls back to when it was added. The blocks count what's still to do: `done` anything but yes, so one
  never ticked counts. That is the one rule for a yes or no everywhere it's read (`records/filters.ts` isYes): only
  true is yes, and one never set is no, in a card's or Claude's filter (`done eq false` and `done neq true` agree), a
  grouping (a count by done has "true" and "false", one never set among the "false"), a page chip, Data's words and
  order, and a preview of each, on Postgres (`records.ts` yesSql, bucketValueSql) as in memory.
- **Home's paper** is `layout.home.recent`: "Recently added", the rows of the lists, newest added first. Each list is one
  read, `GET /api/collections/[id]/rows?order=added` (`records.ts` tablePage's `added` order: by created_at, which a
  moved row keeps, then the entry number), whose first page is its newest 50; older ones are in Data. The read is
  bounded by the list's own rows, with no index of its own. `layout.home.entries` stays for builds that predate it:
  Work's rows, "Due …", by when they were added.
- **Data**: What, Priority, Due date, Done on both lists (revision 9; Work's Type before it), open ones first, then by
  day and time, undated last; the drawer's List row moves a to-do between the lists, keeping its priority (section 5).
- **On the phone** (`DRAWN_CATALOGUE` 5, prototype v69): `renderer/tree/{dueSummary,weekTiles,dayList,monthGrid,
  listCards,monthHeader,todo}.tsx`. The app's look comes from the template it was made from (`ui/tokens.ts` lookOf, as
  the web's header does in `app-data/colour.ts`), so an app whose `apps.color` says blue is orange with no data change:
  To-do's app page header (`TemplateBar`, the big title and the switch white on orange, glass buttons a frosted white,
  an orange glass bar once scrolled), its receipt on Home (white words, titles semibold), its template page's phone, its
  ticks, today's circle, the picked day's fill and its drawer's Save and chips; Expenses' look is every other app's, as
  it was. Home's papers slide with its pager and the fade behind the dock goes from one app's colour to the next with it
  (`features/shell/home-looks.ts`). Both follow the pager's place with the finger and its glide, so each slide carries its
  own paper across, and stand on the page in place once it lands, lays out again (a keyboard, a new size) or Home comes
  back, and on the app picked whenever it or the apps change or Home lays out, while nothing moves them; the app page sets the fade to its own app's colour whenever it shows. A summary's count tapped brings the week's top to just under the bar; a day opened
  is brought into view under the bar (`TreeScroll` showBelow, the prototype's tdShowBelow), and the app page opens at
  its top. A tick in a set keeps its row there, struck through, once a read leaves it out, until the set closes, and
  unticking it there or with the undo ring brings it back and counts it at once (`renderer/tree/sets.ts`
  keptDone, on every write of its done); opening the app page closes
  a set left open (`store.ts` resetPeriods). A tick shows
  at once wherever the to-do is drawn (`useUpdateRecord` patches the cached cards' reads, `records/row-patch.ts`
  patchBlockRows), then the undo ring offers "Undo Done"; opening one again says nothing. A to-do's writes reach the
  server in the order made (`useUpdateRecord` inOrder), so a quick Undo is the one kept even when the tick's request is slower. The week's pager, its header carrying ‹ ›,
  pages on Home too, inside Home's own pager, by those arrows only: it takes no swipe, so a swipe on it moves Home to
  the next app (`poc.html` v58). A template's phone draws this week alone. Home's own copy of a card's state goes back
  to its defaults whenever Home comes back into view or the app comes back from the background (`store.ts` resetHome),
  so it reopens on this week with today picked and folded, as the app page reopens on the pay month it's in. Recently
  added reads each list's first `order=added` page, kept beside the table's other reads so a tick or an edit shows there
  at once, "10 mins ago" worded against the server's day at the clock's time. A to-do's drawer finds its row in the
  table's cached reads, else reads it by its id (`GET /api/records/[id]`), one read however deep it sits in Data's order.
  The drawer's List chips turn the form into that list's and its save moves the row (`to`), shown at once as it leaves
  its table, while the drawer keeps the row it opened, looking for nothing more, until the server answers, and keeps what
  was typed when it refuses; When is a day and a time side by side with
  "No date", a time with no day is today's, and an empty What says the add form's `empty` words ("Say what it is.").
  Data's lists say how many each holds, and a yes is a tick in To-do's orange. Settings lists Work and Personal with
  how many to-dos each holds, Claude ("Connected" or "Not connected") and "Made from", then Name and Delete as before.
- **A to-do said with no day is today's.** The `date` field's description tells the model ("today when no day is said")
  and its `defaultNow` has the server fill today (APP_TZ) when the model leaves it out, in a capture, the voice agent's
  record and Claude's `add_entry` alike; a day or a time said is followed. The drawer's "No date" sends the day as none,
  which `createRecord` keeps empty for a person only (Claude's none is a blank, filled), so a person can still leave one
  undated by hand. A build on catalogue 3 or 4 sends it as "", which `POST /api/records` reads as none
  (`form-entry.ts` olderBuildBlanks), so an older phone holding an upgraded To-do keeps it too. `templates:upgrade` gives existing
  To-do apps the field's new words and default (revision 3).
- **Local sample.** `scripts/seed-todo-sample.ts` (behind `local-only.ts`) adopts To-do and adds Lim's to-dos around the
  server's today, each added when the prototype says; `MONEY_TODAY=2026-11-15` stands on the prototype's Sunday.
- **Revision 2, and its upgrade.** Production has run since 6 November, so To-do apps may be deployed: v68's cards are
  revision 2, and `pnpm templates:upgrade` (in `pnpm release`) brings every app adopted from To-do (its slug and its fixed
  `layout` in `apps.config`) to it in place, as it does Expenses (section 2, "Upgrading an app"): the week and the month
  keep their ids, the forms stay, the rows don't change, and `minCatalogue` becomes 4. An app of the slug with no fixed
  layout is left alone. `agent/tests/templates-upgrade.test.ts` holds it to that from revision 1's cards
  (`packages/shared/test/todo-r1.ts`). A build that draws catalogue 3 is no longer sent To-do (`x-catalogue`): the gallery doesn't list it, and its page and
  `/adopt` answer 404. One that
  still holds an upgraded app draws its cards without the summary (`optional`), the month's key beside its name, and a
  set never shown. Any later edit its apps should get bumps `revision` again.
- **Revision 3** (prototype v69): the summary on Home and its sets of today, tomorrow and the week (`dueSentence`), the
  week's tiles and dots, and the date dated today when none is said. `templates:upgrade` takes To-do apps to it, and
  each list's fields to the spec's words and options (the rows don't change); `minCatalogue` becomes 5, so a build on
  catalogue 4 is no longer sent To-do, and one still holding an upgraded app draws the week without its summary.
  Expenses' revision 3 goes the same way (catalogue 5: its pay month's `sentence`). Revision 2's cards stay drawable
  (`packages/shared/test/expenses-r2.ts`, `todo-r2.ts`).
- **Revision 5** (2026-11-16, prototype v70's lists and previews): To-do's week on the page with no `card` (its tree is
  the summary and the pager), its header's `today`, no `dots`, and its day list's `group` with the card's bool state
  `group`; Expenses' calendar day's `commitTotal`; and both templates' open tables a `data.view` (spec.ts `RowView`: a
  `title`, an `amount` or a `tick`, the `rows` that matter and the `more` under "Show more", each a field, a `when`, a
  `logged` day at the time it was added, or a `meta`: `saved_in`, `added`, `edited`, `added_by`), which the phone draws
  as a preview in front of the edit form ([mobile.md](mobile.md) "Lists and previews"). `checkTemplateSpec` holds a
  view to its table's fields. `templates:upgrade` brings both templates' apps to it in place: the week and the calendar
  keep their ids, `apps.config.data` takes the views, the rows don't change, and `minCatalogue` stays 5. Revision 4's
  week stays drawable (`packages/shared/test/todo-r4.ts`: white tiles on its card, its dots, and the day as a
  checklist with no tree button), and a table with no `view` opens straight to its form, as before.
- **Revision 4** (2026-11-10, Home's apps page): both templates gain their notification rules (`notify`) and their card
  on Home's apps page (`layout.home.card`), as data ([notifications.md](notifications.md)); their cards are revision
  3's. `appConfigOf` copies both into `apps.config`, so `templates:upgrade` brings every To-do and Expenses app them in
  place with no change to its cards, rows or catalogue (`minCatalogue` stays 5: nothing a card draws is new, and an
  older build ignores what it doesn't read). Expenses' over-plan rule reads the engine's `overPlanShare`, and its card's
  pill `daysAfterToday`, two named figures of `money.today` beside `overPlan`.
- **Revision 11** (2026-12-06, round 93): To-do's `time` is a clock field (`options.clock`): the record check takes
  only 24-hour "HH:MM", the hour 00 to 23 and the minutes 00 to 59 (`CLOCK_PATTERN`, `registry/fields.ts`), on every
  path (a capture's reading drops any other time to none, a spoken change or a form refuses it), so digits said as a
  code ("six eight six six eight") are never a time ("06:86"). `templates:upgrade` gives both lists' time the option
  in place; nothing rewrites a stored value. A row an older build saved with an impossible time keeps it, shows no time
  (`clockTime` says nothing, Data's When the day alone) and saves its other edits: a write isn't held to the pattern
  for a value it leaves as stored (`RecordSchemaOptions.kept`, record-change.ts). An older build reads the option as
  nothing; its form's time is the server's to refuse.

## Rejected

- **`custom` v2 as the stored component.** A version bump breaks saved custom views on older builds, and its schema is
  non-recursive on purpose.
- **Normalised money tables and `money_commands`.** Nothing queries payday history or moves on their own, and commands are
  idempotent by content. Five tables and five RLS policies buy nothing.
- **`records.meta`, money columns on `records`, `records.origin`, `edited_at`.** A side table keeps `records` generic and keeps
  hidden facts out of every plain select. `source` and `updated_at` already do the other two jobs.
- **Storing Changes by pay-month index.** It needs a second representation beside Data's From dates. Dates plus one re-anchor
  stay closest to the prototype. `pm` stays on the wire only, where an offset would shift at midnight.
- **A `widget` block wrapping widgets inside trees.** A `widget` card already sits on the page. Retire kinds by mapping them.
- **A second tree renderer on web.** The settled scope is that web isn't redesigned, and `summary` also serves older builds.
- **`upgradeSpec()` reading v1 as v2.** Optional keys leave v1 untouched with less code.
- **Merging notices into `/api/captures` behind a header.** A new route leaves the old contract alone.
- **`seq` action, `components.key` column, a `catalog` number in every config.** A tap is already a list, `config.key` needs no
  migration, and the build walks the tree anyway.
- **A list of approved lines for AI edits.** It moves a card's words out of its config. Ops can't edit text on money cards
  instead.
- **Locked tables with no engine, and a generic Fix for them.** Nothing asks for one yet, and it can ship additively.
- **Other bug fixes.** Bug 7 with no wheel: the prototype's flow has one, and a later start for the new amount is legitimate.
  Bug 2 counting a row with no calendar cell: its Money in total would no longer match its marks. An Undo batch for bug 3:
  the prototype offers no Undo on that flow.
- **Stored executable UI.** ADR-004 decided this.
