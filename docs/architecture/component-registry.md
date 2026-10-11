# Component registry

The registry (`src/lib/registry/components.ts`) is the only vocabulary a mini-app page can use. Every type is one of our own components: the LLM picks it and fills its config (`{ type, version, title, config }`), and `config` must validate against the JSON Schema registered for `(type, version)`. No type carries model-written UI code.

| Type | Config (v1) | Renders |
| --- | --- | --- |
| `form` | `collection`, optional `fields[]` subset, `submitLabel` | inputs for the collection's fields, posts to `/api/records` |
| `table` | `collection`, `columns[]`, optional `sort {field, direction}`, `limit` | rows of records |
| `chart` | `collection`, `kind` bar/line/pie, `x {field, bucket value/day/week/month}`, `y {aggregate sum/count/avg/min/max, field?}`, optional `series` (a select: one series per choice, at most 6 plus Other; bar/line only), `stack` stacked/grouped (bar with series) | ECharts |
| `summary_card` | `collection`, `label`, `aggregate`, `field?`, `period` today/week/month/all, optional `compare` "previous" (not with `all`), `goodDirection` up/down | one headline number, with a ▲/▼ % chip against the previous period when `compare` is set |
| `calendar` | `collection`, `dateField`, `titleField`, optional `style` agenda/heatmap, `heat {aggregate count/sum, field?, thresholds? (≤4)}` | month grid: agenda (newest entries per day) or heatmap (days shaded in 4 tones of the app colour plus empty, with a legend) |
| `funnel` | `collection`, `stage` (a select; its choices in order are the stages), `aggregate` count/sum, `field?` (sum), `period?` | how many entries (or how much) reach each stage, with the share of the first (`FunnelComponent.tsx`) |
| `heatmap` | `collection`, `layout` year/weekday_hour, `dateField` (datetime for weekday_hour), `aggregate` count/sum, `field?`, `thresholds?` (≤4) | a GitHub-style year of days, or weekday × hour (`HeatmapComponent.tsx`, CSS grid) |
| `burndown` | `collection`, `field` (number/currency), `dateField`, `budget`, `period` week/month **or** `from` + `to` (inclusive) | running total against an even-pace line to the budget, with what is left (`BurndownComponent.tsx`) |
| `goal` | `collection`, `aggregate` count/sum/avg, `field?`, `period` today/week/month/year, `target`, optional `style` bar/ring/gauge, `direction` up/down, `pace`, `label` | progress towards a target, or against a limit (`GoalComponent.tsx`, `GoalGauge.tsx`) |
| `streak` | `collection`, optional `label`, `field` + `min` (a day counts only when its total reaches `min`) | current and best run of consecutive days, the last 14 as dots (`StreakComponent.tsx`) |
| `leaderboard` | `collection`, `groupBy` (select/text), `aggregate` count/sum/avg, `field?`, `limit?` (≤10, default 5), `period?` | the top groups with proportional bars (`LeaderboardComponent.tsx`) |
| `upcoming` | `collection`, `dateField`, `titleField`, optional `subtitleField`, `statusField` + `doneValue`, `overdueDays` (default 30), `limit` (≤20, default 8) | what is late and what is next, soonest first (`UpcomingComponent.tsx`) |
| `kanban` | `collection`, `groupField` (select/boolean), `titleField`, optional `subtitleField`, `amountField`, `sumField`, `dateField`, `order` newest/date_asc, `perColumn` (≤10) | a read-only board: one column per choice with its count (and sum) and its top cards (`KanbanComponent.tsx`) |
| `filter_chips` | `collection`, `field` (select/boolean), optional `counts` (default true) | a row of chips that sets the page filters (`?f=`) for the other cards of its collection (`FilterChips.tsx`) |
| `custom` | `collection`, `wide`, `queries[]`, `blocks[]` (see below) | a view designed for one app (`CustomComponent.tsx`) |

Configs reference collections and fields by `key`, never by id, so a config is portable between environments and readable by the LLM.

The schemas and lints of the newer types live beside `components.ts`, grouped: `charts.ts` (funnel, heatmap, burndown, chart `series`/`stack`), `metrics.ts` (goal, streak, leaderboard, summary_card `compare`/`goodDirection`) and `lists.ts` (upcoming, kanban, filter_chips). Each exports a `lint*(config, collection)` that `lintBlueprint` calls, and the field keys it reads for `dependents.ts` (removing a field a component is built on removes it; an optional one is dropped from its config; a chart split by a removed `series` loses the split).

## Shared foundation

- **Loaders**: every data component runs its own bounded, parameterised query through `src/lib/records.ts` (`seriesData`, `dayBuckets`, `periodRange`, `streakDays`, `upcomingRows`, `groupedRows`, …). `records-charts.ts`, `metrics-data.ts` and `records-lists.ts` are thin compositions of those loaders per group.
- **Page filters** (`src/lib/page-filters.ts`): `?f=<field>:<value>` or `?f=<collection>.<field>:<value>`, repeatable (same field = OR, different fields = AND). Parsed once on the app page, narrowed per collection (`filtersFor`) and ANDed into every loader (`pageWhere`); invalid ones are dropped. A card's Suspense key includes its collection's filters, so it re-streams when they change, except `filter_chips`, keyed by its id because it updates optimistically. The Renderer moves chips to just before the first other card of their collection.
- **Charts** (`src/components/renderer/echarts-base.ts`): the shared ECharts look (series colours, schemes, tooltip, grid, axes, `SHADE_MIX`), drawn by `<EChart>`. `heat-scale.ts` holds the shading steps shared by the CSS-grid heatmap and the calendar heatmap.
- **Data wrappers**: `ChartsData.tsx`, `MetricsData.tsx`, `ListsData.tsx` hold each group's async Server Components; they use Renderer's exported `load` (a failed query becomes that card's error card).
- **Where they show**: the app page's Overview passes every type but `form` and `table` to `<Renderer types>` (`OVERVIEW_TYPES` in `src/app/(app)/apps/[slug]/page.tsx`); a new type must be added there too.

## The same schema in four places

1. Shown to the LLM inside the blueprint prompt (`registryDescription()`).
2. Enforced on save (`lintBlueprint` calls `validateComponentConfig`).
3. Enforced before render (`getAppBundle` migrates then validates; an invalid config renders an error card). Rows of a type no longer in the registry (the retired `code` view) are skipped there, not shown as errors; the rows stay in the database.
4. Used by the renderer switch `${type}@${version}`.

## Versioning rules

- Never edit a published schema. Add `{ type, version: n+1, schema, migrateUp }`.
- `migrateUp(previous)` is a pure function from version n to n+1. `migrateConfig` walks the chain lazily on read; a backfill job can rewrite rows eagerly later.
- Evolution within a version is additive only: new optional keys with defaults, never a repurposed key.
- Add a fixture config per version and assert that migrating it validates against the latest schema.

## Colour cards (`card`)

The display components (summary_card, chart, goal, streak, leaderboard, funnel, heatmap, burndown, calendar, upcoming, kanban; not form, table or filter_chips) take one optional key added within v1: `card: "plain" | "color"` (`CARD_PROPS` in `src/lib/registry/card.ts`, spread into each schema). `color` fills the card with the app palette's strong tone (the first series colour Renderer passes; the default data blue for an uncoloured app) and draws it in white. `src/components/renderer/color-card.tsx` holds the shared pieces: `onColorTokens` re-declares the page tokens inside the card (the same mechanism as a block view's hero look, which uses it too), `ColorCard` / `colorCardProps` wrap the card, `GlassWell` holds canvas charts, and canvas charts switch to echarts-base's on-colour scheme. The build prompt and `lintBlueprint` keep it to at most 2 headline cards per app.

## Adding a component type

1. Add the TypeBox schema and a `REGISTRY` entry.
2. Add cross-reference checks in `lintBlueprint` (which fields it references, what types they must be).
3. Add a renderer under `src/components/renderer/` and a case in `Renderer.tsx`.
4. Add it to `OVERVIEW_TYPES`, `KIND` and `tileOf` in `src/components/renderer/bento.ts`, and `planFieldRemoval` in `dependents.ts`.
5. Add it to `BUILDER_TYPES` and give it a `USE_WHEN` line plus a menu entry in the blueprint system prompt (`src/prompts/PROMPTS-BUILD-APP/DESIGN/system.ts`), so the builder knows when to pick it.
6. Document it on `/docs` (`catalog.ts` + an `Entry` in `page.tsx`).

## The `custom` component: designed views

`custom` lets a model design a view for one person's situation without writing UI code (`src/lib/registry/custom.ts`). The app builder never uses it (`BUILDER_TYPES`); views are designed one at a time by the DESIGN-VIEW prompt flow, from the home page chat or the "Add component" box on an app's Overview.

- **queries**: named reads of one collection. `value` (one aggregate), `series` (aggregate per group: a field's value, or day/week/month of a date field) or `rows` (up to 24 entries, optional sort). Any query may add a `period` and up to 4 `filters`. They run as parameterised SQL in `customData` (`src/lib/records.ts`), in one tenant transaction, bounded like the built-in components.
- **blocks**: hero (the one big number, with icon, eyebrow, corner verdict and caption), heading, text, stat (optional icon), progress (bar or ring), badge (with an optional condition), icon (a round chip; inside repeat items `cases` pick the icon and tone per row, e.g. by status), bars, chart, divider, and `repeat`, which draws its items once per row of a `rows` query as a grid of cards or a sideways-scrolling `strip` of small tiles.
- **look** (optional): `plain` (white card) or `hero` (filled with a palette's strong tone or black, white text). `alert {when, color, text?}` switches the fill and the hero's verdict while a condition holds. A hero view re-declares the page tokens inside its own box, so every block reads correctly on colour.
- **icons**: a fixed set named by meaning (`VIEW_ICONS`), mapped to Hugeicons in `CustomComponent.tsx`. Text placeholders also take `{today}`.
- **values**: `{number}`, `{query}` (a value query), `{field}` (inside repeat items), or one arithmetic step `{op, a, b}`. Text takes `{query_name}` / `{field_key}` placeholders.

The schema is not recursive on purpose (blocks hold items, items hold nothing). `lintCustom` checks every reference against the collection's real fields; it runs on the model's reply (with one repair) and again in `saveView` whatever the caller sent. Removing a field removes any custom view that reads it (`customFieldKeys`). Any component can be removed from the page (hold or right-click it, `DELETE /api/components/[id]`); its table and entries stay.
