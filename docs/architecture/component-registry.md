# Component registry

The registry (`src/lib/registry/components.ts`, built from one module per type in `src/lib/registry/types/`) is the only vocabulary a mini-app page can use. Every type is one of our own components: the LLM picks it and fills its config (`{ type, version, title, config }`), and `config` must validate against the JSON Schema registered for `(type, version)`. No type carries model-written UI code.

| Type | Config (v1) | Renders |
| --- | --- | --- |
| `form` | `collection`, optional `fields[]` subset, `submitLabel` | inputs for the collection's fields, posts to `/api/records` |
| `table` | `collection`, `columns[]`, optional `sort {field, direction}`, `limit` | rows of records |
| `chart` | `collection`, `kind` bar/line/pie, `x {field, bucket value/day/week/month}`, `y {aggregate sum/count/avg/min/max, field?}`, optional `series` (a select: one series per choice, at most 6 plus Other; bar/line only), `stack` stacked/grouped (bar with series) | ECharts |
| `summary_card` | `collection`, `label`, `aggregate`, `field?`, `period` today/week/month/all, optional `compare` "previous" (not with `all`), `goodDirection` up/down | one headline number, with a ▲/▼ % chip against the previous period when `compare` is set |
| `calendar` | `collection`, `dateField`, `titleField`, optional `style` agenda/heatmap, `heat {aggregate count/sum, field?, thresholds? (≤4)}` | month grid: agenda (newest entries per day) or heatmap (days shaded in 4 tones of the app colour plus empty, with a legend) |
| `funnel` | `collection`, `stage` (a select; its choices in order are the stages), `aggregate` count/sum, `field?` (sum), `period?` | how many entries (or how much) reach each stage, with the share of the first (`FunnelComponent.tsx`) |
| `heatmap` | `collection`, `layout` year/weekday_hour, `dateField` (datetime for weekday_hour), `aggregate` count/sum, `field?`, `thresholds?` (≤4), `also?` (up to 3 `{ collection, dateField }` of other tables in the same app counted into the same days; count only, no table twice) | a GitHub-style year of days, or weekday × hour (`HeatmapComponent.tsx`, CSS grid) |
| `burndown` | `collection`, `field` (number/currency), `dateField`, `budget`, `period` week/month **or** `from` + `to` (inclusive) | running total against an even-pace line to the budget, with what is left (`BurndownComponent.tsx`) |
| `goal` | `collection`, `aggregate` count/sum/avg, `field?`, `period` today/week/month/year, `target`, optional `style` bar/ring/gauge, `direction` up/down, `pace`, `label` | progress towards a target, or against a limit (`GoalComponent.tsx`, `GoalGauge.tsx`) |
| `streak` | `collection`, optional `label`, `field` + `min` (a day counts only when its total reaches `min`) | current and best run of consecutive days, the last 14 as dots (`StreakComponent.tsx`) |
| `leaderboard` | `collection`, `groupBy` (select/text/location), `aggregate` count/sum/avg, `field?`, `limit?` (≤10, default 5), `period?` | the top groups with proportional bars (`LeaderboardComponent.tsx`) |
| `upcoming` | `collection`, `dateField`, `titleField`, optional `subtitleField`, `statusField` + `doneValue`, `overdueDays` (default 30), `limit` (≤20, default 8) | what is late and what is next, soonest first (`UpcomingComponent.tsx`) |
| `kanban` | `collection`, `groupField` (select/boolean), `titleField`, optional `subtitleField`, `amountField`, `sumField`, `dateField`, `order` newest/date_asc, `perColumn` (≤10) | a read-only board: one column per choice with its count (and sum) and its top cards (`KanbanComponent.tsx`) |
| `filter_chips` | `collection`, `field` (select/boolean), optional `counts` (default true) | a row of chips that sets the page filters (`?f=`) for the other cards of its collection (`FilterChips.tsx`) |
| `custom` | `collection`, `wide`, `queries[]`, `blocks[]` (see below) | a view designed for one app (`CustomComponent.tsx`) |
| `widget` | `collection`, `kind` (total, daily_bars, group_share, entries, open_items, item_board, week_bars, week_days, heatmap, top_values, progress, cost_per_use), what it reads (`aggregate` sum/count/max, `field`, `dateField`, `period` today/week/month or `days`, `groupBy`, `rank` value/count, `lastEntry`, `detailField`, `titleField`, `metaFields`, `trailingField`, `dueField`, `doneField`, `doneAtField`, `waitingDays`, `related {collection, dateField?, label}`), its thresholds (`limit`, `goal`, `cost` with `currency` and `dayLabel`, `streakMin`, `recentDays`), `compare`, `goodDirection`, `status` (trend/streak/overdue/per_day_limit/week_streak), and per surface `home {order 1/2, …}` / `page {…} \| false` (title, unit, caption, valueLabels, height, layout, rows, weeks, cell, gap, scale, bare) | a template's card configured by data: the Expo app draws it from generic blocks (`apps/mobile/src/renderer/widgets/`), the web a plain fallback card (`WidgetFallback.tsx`). Templates only (`builder: false`) |

| `blocks` | `key`, `collection`, `summary` (required), optional `home {order}`, `values {now, page}` (engine groups), `reads {name: read}`, `state`, `pages {by, state, from, to, onSwipe}`, `doneField`, `doneAtField`, `tree` (blocks from the catalogue) | a template's card drawn from catalogue blocks (`packages/shared/src/blocks/`). The web draws its `summary` only. Templates only (`builder: false`) |

Configs reference collections and fields by `key`, never by id, so a config is portable between environments and readable by the LLM.

Each type is one **component module** (`src/lib/registry/types/<type>.ts`, interface in `src/lib/registry/module.ts`) holding its schema and version chain, its menu label, tile size, whether the builder may pick it and when (`guidance`), its lint, and what removing or adding a field does to it. A second file per type, its **view** (`src/components/renderer/views/<type>.tsx`), loads its data (SQL), computes the same data from sample entries for template previews, and renders it.

## Shared foundation

- **Loaders**: every data component runs its own bounded, parameterised query through `src/lib/records.ts` (`seriesData`, `dayBuckets`, `periodRange`, `streakDays`, `upcomingRows`, `groupedRows`, and for widgets `rangeValue`, `itemRows`, `groupMaxRows`, `relatedDayCounts`, …). `records-charts.ts`, `metrics-data.ts`, `records-lists.ts` and `widget-data.ts` are thin compositions of those loaders per group.
- **Page filters** (`src/lib/page-filters.ts`): `?f=<field>:<value>` or `?f=<collection>.<field>:<value>`, repeatable (same field = OR, different fields = AND). Parsed once on the app page, narrowed per collection (`filtersFor`) and ANDed into every loader (`pageWhere`); invalid ones are dropped. A card's Suspense key includes its collection's filters, so it re-streams when they change, except `filter_chips`, keyed by its id because it updates optimistically. The Renderer moves chips to just before the first other card of their collection.
- **Charts** (`src/components/renderer/echarts-base.ts`): the shared ECharts look (series colours, schemes, tooltip, grid, axes, `SHADE_MIX`), drawn by `<EChart>`. `heat-scale.ts` holds the shading steps shared by the CSS-grid heatmap and the calendar heatmap: counts that are mostly small (75th percentile at most 4, such as sessions per day) get one shade per count, 1, 2, 3 and 4+, and the legend says so (`heatLegendLabels`: "1", "2", "3", "4+"); larger values split at their quartiles.
- **Views** (`src/components/renderer/views`): `Renderer` and `TemplatePreview` both dispatch through `viewFor(type)`; Renderer wraps each `load` in its own Suspense boundary and error card, and times it (`src/lib/usage/card-timing.ts`: a `card.<type>` latency sample per load, and a `slow_card` JSON log line at or above `SLOW_CARD_MS`, default 300 ms).
- **Where they show**: the app page's Overview passes `OVERVIEW_TYPES` (every module with `onOverview`, so all but `form` and `table`) to `<Renderer types>`.

## The same schema in four places

1. Shown to the LLM inside the blueprint prompt (`registryDescription()`).
2. Enforced on save (`lintBlueprint` calls `validateComponentConfig`).
3. Enforced before render (`getAppBundle` migrates then validates; an invalid config renders an error card). Rows of a type no longer in the registry (the retired `code` view) are skipped there, not shown as errors; the rows stay in the database.
4. Used by the renderer: `viewFor(type)` draws the latest version (older configs were migrated on read).

## Versioning rules

- Never edit a published schema. In the module, move the old one into `history` and declare `version: n+1`, the new `schema` and `migrateUp`.
- `migrateUp(previous)` is a pure function from version n to n+1. `migrateConfig` walks the chain lazily on read; a backfill job can rewrite rows eagerly later.
- Evolution within a version is additive only: new optional keys with defaults, never a repurposed key.
- Add a fixture config per version and assert that migrating it validates against the latest schema.

## Colour cards (`card`)

The display components (summary_card, chart, goal, streak, leaderboard, funnel, heatmap, burndown, calendar, upcoming, kanban; not form, table or filter_chips) take one optional key added within v1: `card: "plain" | "color"` (`CARD_PROPS` in `src/lib/registry/card.ts`, spread into each schema). `color` fills the card with the app palette's strong tone (the first series colour Renderer passes; the default data blue for an uncoloured app) and draws it in white. `src/components/renderer/color-card.tsx` holds the shared pieces: `onColorTokens` re-declares the page tokens inside the card (the same mechanism as a block view's hero look, which uses it too), `ColorCard` / `colorCardProps` wrap the card, `GlassWell` holds canvas charts, and canvas charts switch to echarts-base's on-colour scheme. The build prompt and `lintBlueprint` keep it to at most 2 headline cards per app.

## Adding a component type

Two files, then one line in each registry list. Everything else (ComponentType, BUILDER_TYPES, OVERVIEW_TYPES, REGISTRY, KIND, tile sizes, the build prompt's menu, `lintBlueprint`, `planFieldRemoval` / `planFieldAddition`, the Renderer and TemplatePreview dispatch) derives from them.

1. **Module** `src/lib/registry/types/<type>.ts`: the TypeBox schema (flat, fields referenced by key, `...CARD_PROPS` for a display card) and `defineComponent({ type, schema, label, guidance, tile, lint, fieldKeys, onFieldRemoved?, onFieldAdded?, lintRelated?, onRelatedFieldRemoved?, builder?, onOverview? })`.
   - `lint(config, collection)` returns readable problems; use `lintKit(collection)`: `need(key, label, types?)` for every field reference, `aggregate(agg, field)`, `choices(field, label, min)`, and check numbers (targets above 0, spans within the loader caps). Problems go back to the model for a repair, so say how to fix it.
   - A component that reads other tables of the app (as the heatmap's `also` does) checks them in `lintRelated(config, collections)` (default: no problems) and handles their removed fields in `onRelatedFieldRemoved` (default: keep, so implement it or a stale reference survives).
   - `fieldKeys` lists every field the config reads; by default removing one removes the component. Override `onFieldRemoved` to return `{ update: config }` when it can keep working without an optional field.
2. Add the module to `MODULES` in `src/lib/registry/components.ts` (its position is its place in the prompt) and re-export its config type there.
3. **View** `src/components/renderer/views/<type>.tsx`: `defineView("<type>", { skeleton, load, render })`. `load` composes the loaders of `src/lib/records*.ts`; `render(data, ctx)` returns the renderer component (`ctx.mode` is live, preview or thumb). Add it to `VIEWS` in `views/index.ts`; the mapped type fails the build until you do. For the template previews (web and Expo), write the in-memory twin of `load` in `packages/shared/src/templates/preview-data.ts` and add a case calling it to `previewComponentData` in `packages/shared/src/templates/preview-overview.ts`; its exhaustive switch fails the build until you do.
4. Rules that span components (colour cards, filter chips, the card budget, a form per collection) live in `src/lib/registry/rules.ts`, not in a module.
5. Document it on `/docs` (`catalog.ts` + an `Entry` in `page.tsx`) and in the table above.
6. Check: `pnpm typecheck`, `pnpm templates:seed` (refuses any default template or starter that fails the rules).

## Rules (`src/lib/registry/rules.ts`)

`lintBlueprint` = `lintCollections` (unique keys, select choices, one date field, at most `MAX_TABLES_PER_APP` collections and `MAX_FIELDS_PER_TABLE` fields each, from `src/lib/limits.ts`) + no field description of only spaces (the schema's `minLength: 1` refuses an empty one) + `lintComponent` per component (latest version, schema, known collection, the module's lint) + `lintPage` (at most 2 `card: "color"`, at most 3 summary cards and 2 charts per app, filter chips on a select of 3+ choices with 2+ other cards and one per collection, a form per collection).

## The `custom` component: designed views

`custom` lets a model design a view for one person's situation without writing UI code (`src/lib/registry/custom.ts`). The app builder never uses it (`BUILDER_TYPES`); views are designed one at a time by the DESIGN-VIEW prompt flow, from the home page chat or the "Add component" box on an app's Overview.

- **queries**: named reads of one collection. `value` (one aggregate), `series` (aggregate per group: a field's value, or day/week/month of a date field) or `rows` (up to 24 entries, optional sort). Any query may add a `period` and up to 4 `filters`. They run as parameterised SQL in `customData` (`src/lib/records.ts`), in one tenant transaction, bounded like the built-in components.
- **blocks**: hero (the one big number, with icon, eyebrow, corner verdict and caption), heading, text, stat (optional icon), progress (bar or ring), badge (with an optional condition), icon (a round chip; inside repeat items `cases` pick the icon and tone per row, e.g. by status), bars, chart, divider, and `repeat`, which draws its items once per row of a `rows` query as a grid of cards or a sideways-scrolling `strip` of small tiles.
- **look** (optional): `plain` (white card) or `hero` (filled with a palette's strong tone or black, white text). `alert {when, color, text?}` switches the fill and the hero's verdict while a condition holds. A hero view re-declares the page tokens inside its own box, so every block reads correctly on colour.
- **icons**: a fixed set named by meaning (`VIEW_ICONS`), mapped to Hugeicons in `CustomComponent.tsx`. Text placeholders also take `{today}`.
- **values**: `{number}`, `{query}` (a value query), `{field}` (inside repeat items), `{series, pick}` (the highest or lowest group of a series query: a value query's `max` is the single largest entry, not the best group), or one arithmetic step `{op, a, b}`. Text takes `{query_name}` / `{field_key}` placeholders, and `{series_name.top}` / `{series_name.bottom}` for the name of that group.

The schema is not recursive on purpose (blocks hold items, items hold nothing). `lintCustom` checks every reference against the collection's real fields; it runs on the model's reply (with one repair) and again in `saveView` whatever the caller sent. Removing a field removes any custom view that reads it (`customFieldKeys`). Any component can be removed from the page (hold or right-click it, `DELETE /api/components/[id]`); its table and entries stay.

## Widgets: templates as data

A `widget` (`packages/shared/src/registry/types/widget.ts`, re-exported at `src/lib/registry/types/widget.ts` like every other type) is how a template configures a card without new code: the kind picks the shape, the rest of the config says what it reads and its thresholds, so Gym's weekly goal is `goal: 4` and its membership `cost: 200` (`packages/shared/test/blueprint.test.ts` keeps each on one card). A key a kind does not read fails the lint (`READ_BY`), so every option says where it belongs. Three files hold everything that is not drawing:

- `packages/shared/src/widgets/data.ts`: what each kind's read returns (`WidgetData`), the same on Home and the app page;
- `packages/shared/src/widgets/derive.ts`: the derived numbers (trend, daily limit, budget share, a streak of days or of weeks, week days, heatmap columns or a calendar month, personal bests, a progress line's weeks, a cost per use, day groups, how long ago, a rolled-in due day), pure and unit-tested;
- `packages/shared/src/widgets/surface.ts`: each surface's look (`surfaceOf`) and which two widgets go on Home (`homeWidgets`).

`src/lib/widget-data.ts` reads each kind from the database (`agent/tests/widget-data.test.ts` holds it to the template preview's `previewWidget` on the same entries). Its windows:

| Kind | Reads |
| --- | --- |
| `total` | the aggregate over the period (default month); with `compare`, the previous period to the same day; `count` = entries in the period |
| `daily_bars` | per-day buckets of the last `days` (default 7) days, today last |
| `group_share` | the period's groups (`groupStats`), largest first or with `rank: "count"` most entries first (at most 50), each with its entry count and the local day of its latest entry up to today, and the period's exact total; a text group matched without case or spaces. Drawn as bars (with `lastEntry`, "11 days ago" beside each), or ranked by count as a list ("Teh tarik, 9 times, RM 25.20") |
| `entries` | the newest 50 by the collection's date, how many in all, and with `related` the other table's entries per local day shown |
| `open_items`, `item_board` | up to 50 open to-dos (doneField not true), soonest due first and undated last, then (item_board) the 20 newest done; `due`/`time` from `dueField` (time only for a datetime), `doneAt` as stored, `added` the entry's saved time; `total` = every open one. An open_items list with a `period` holds only those due by its end (the overdue rolled in, each "from Tue" in grey, no red count); with `waitingDays` only those saved more than that many days ago, longest waiting first ("added 23 days ago"), and the card is not drawn while there are none. The board's To do segment is Today (overdue rolled in), This week, Later and No date |
| `week_bars`, `week_days` | per-day buckets of this week, Monday to Sunday; week_bars the previous week to the same day, week_days the streak (`streakDays`) and, with `status: "week_streak"`, the weeks in a row that reached `goal` days (from the 52 weeks' buckets) |
| `heatmap` | per-day buckets from the Monday 51 weeks back to today (52 columns); with `period: "month"` drawn as the calendar month (a column per weekday, the days outside it blank, no trend) |
| `top_values` | each group's max of `field` on the first day it was reached, up to 20; a text group matched without case or spaces |
| `progress` | over the weeks its surfaces draw (`progressWeeks`, default 12), the 5 groups with the most entries holding a value (`progressRows`), each its aggregate per week (Monday) and, with `detailField`, that field on the entry that set a week's max ("55 kg × 8"); the page offers the groups as chips, Home draws the first |
| `cost_per_use` | the days of the period so far (default month) with an entry; drawn as `cost` divided by them in `currency` ("RM 12.50", "16 visits"), the cost itself before the first |

Day buckets are by `dateField`, else the collection's date field; `max` is summed per day. A ticked to-do is written through `PATCH /api/records/[id]` (`src/lib/record-change.ts`) with the values its done rule gives (`packages/shared/src/records/mark-done.ts` `flagRule`: `doneField` true and `doneAtField` now, both cleared when unticked), the same write Home's band makes when it checks a row off: the values given are merged over the entry's and the whole entry is checked again.

**Customise** (`/build`, a template adapted in the build chat): the design model writes only builder types, so the template's widgets are left out of the base it adapts (`src/lib/ai/build-chat.ts` `baseOf`) and put back on its answer (`packages/shared/src/build/carry-widgets.ts` `carryWidgets`): each fitted to the tables it settled on by the widget's own field-removal rules and lint (a widget on a dropped table, or missing its measured field, date or a key its kind requires, is left out; one missing an optional key keeps going without it). The prompt lists the kept cards with their limits, goals and costs (`keptThresholds`), and the reply's optional `kept` sets them from the person's numbers ("my gym is RM 150"): a limit given for one card sets every kept widget of that table that shared it, so a budget drawn twice stays equal. A card the model adds that measures a kept threshold again is dropped: a burndown or a goal "down" for the same amount over the same period as a kept limit, or a goal "up" for the same count or sum and period as a kept goal (same table, aggregate and field, no `only` filter). A week_days goal counts days with an entry, which no builder card counts, so none repeats it. One measuring something else (another field, one category, today, a fixed span) stays.


## Blocks: cards drawn from a catalogue

A `blocks` card (`packages/shared/src/registry/types/blocks.ts`, docs/architecture/template-foundation.md sections 2
and 3) is a tree of blocks the apps ship: `card`, `stack`, `row`, `text`, `title`, `reveal`, `sheet`, `lines`, `figure`,
`meter`, `pager`, `dayColumns`, `monthHeader`, `note`, `payCalendar`, `keyRows`, `dayCards`, `limitBar`, `hiddenAmount`,
`stackedBar`, `ring`, `tiles`, `taskRows`, and To-do's `weekTiles`, `dayList`, `monthGrid` and `listCards`, which draw
each of a card's `lists` by day. Blocks take only tones and enums. Every block, action, sheet, engine value, step
kind and `opens` value has the catalogue version it arrived in (`packages/shared/src/blocks/catalogue.ts`), and a
template's `minCatalogue` is the highest it names.

- **Checks** (`blocks/check.ts`): `checkTree` walks the tree, its actions, conditions, reads and state against the
  closed schemas, within 80 blocks, 8 deep and 16 reads; it runs wherever the schema does, through the module's `check`.
  `checkBlocks` resolves every table, field, engine value, read, state and sheet, and holds the money rule: a card whose
  `values` name an engine group does no arithmetic over money values, writes no figure in its words and reads by pay
  month only. `checkPage` keeps card keys unique, scroll targets real and a shared state one type. `checkTemplateSpec`
  runs all three.
- **Bindings** (`blocks/bind.ts`): `$now.left`, `$page.days`, `$read.cats.count`, `$state.calDay`, `$item.date`;
  text with `{now.limit|rmShort}` holes and `**` bold; formats `rm`, `rmShort`, `rm2`, `number`, `percent`, `days`,
  `dayMonth`, `ordinalMonth`. Taps: `set`, `toggle`, `openSheet`, `scrollTo`, `navigate`, `toggleDone` and `openRow`.
- **Data** (`blocks/data.ts`, `src/lib/blocks-data.ts`, `records.ts` `blockReads`): the engine's `money.today` once and
  `money.payMonth` per page, in ringgit; reads of any table over an explicit day range (`period` by calendar preset or
  pay month, `offset` or `"page"`, `field`, `toDate`, `upTo`); a series also has `.count` and `.sum` over all its
  groups; a rows read gives ids; a days read gives each day with entries, its count from SQL and its first 24, over at
  most 62 days. Pages are by `payMonth`, `month` or `week`, keyed absolutely, a week's and a month's with their `title`
  and `range` in words; the data route sends the
  current page and its neighbours, `GET /api/components/[id]/data?page=<key>` one more, and
  `GET /api/apps/[slug]/data?surface=home` Home's cards with their current page. One money memo per request reads the
  app's facts once, in one REPEATABLE READ snapshot.
- **Previews**: `previewBlocks` (`templates/preview-data.ts`) runs the same plan over the sample entries and
  `spec.preview.facts`, each entry added when `spec.preview.added` says.
- **Builds**: a build sends the catalogue it knows as `x-catalogue` (the phone starts sending it with the flows that run these templates); `GET /api/templates` leaves out a template above it, after the shared
  cache. A request with `x-client` and no `x-catalogue` is version 0; the web sends neither and sees every template.

The phone draws catalogue 5's blocks (`apps/mobile/src/renderer/tree`, `DRAWN_CATALOGUE`); an older build draws a card's `summary`. `agent/tests/blocks-data.test.ts` holds the reads to
the widgets they replace (Cost per visit, Done this week, Today) and to the preview, and `agent/tests/todo-template.test.ts`
To-do's week and month to theirs.
