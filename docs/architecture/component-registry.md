# Component registry

The registry (`src/lib/registry/components.ts`) is the only vocabulary a mini-app page can use. The LLM emits `{ type, version, title, config }` and `config` must validate against the JSON Schema registered for `(type, version)`.

| Type | Config (v1) | Renders |
| --- | --- | --- |
| `form` | `collection`, optional `fields[]` subset, `submitLabel` | inputs for the collection's fields, posts to `/api/records` |
| `table` | `collection`, `columns[]`, optional `sort {field, direction}`, `limit` | rows of records |
| `chart` | `collection`, `kind` bar/line/pie, `x {field, bucket value/day/week/month}`, `y {aggregate sum/count/avg/min/max, field?}` | ECharts |
| `summary_card` | `collection`, `label`, `aggregate`, `field?`, `period` today/week/month/all | one headline number |
| `calendar` | `collection`, `dateField`, `titleField`, optional `style` agenda/heatmap, `heat {aggregate count/sum, field?, thresholds? (≤4)}` | month grid: agenda (newest entries per day) or heatmap (days shaded in 4 tones of the app colour plus empty, with a legend) |
| `custom` | `collection`, `wide`, `queries[]`, `blocks[]` (see below) | a view designed for one app (`CustomComponent.tsx`) |
| `code` | `collection`, `wide`, `queries[]`, `source` (one TSX file) | a bespoke view written as code for one app, run in a sandboxed iframe (`CodeView.tsx`) |

Configs reference collections and fields by `key`, never by id, so a config is portable between environments and readable by the LLM.

## The same schema in four places

1. Shown to the LLM inside the blueprint prompt (`registryDescription()`).
2. Enforced on save (`lintBlueprint` calls `validateComponentConfig`).
3. Enforced before render (`getAppBundle` migrates then validates; an invalid config renders an error card).
4. Used by the renderer switch `${type}@${version}`.

## Versioning rules

- Never edit a published schema. Add `{ type, version: n+1, schema, migrateUp }`.
- `migrateUp(previous)` is a pure function from version n to n+1. `migrateConfig` walks the chain lazily on read; a backfill job can rewrite rows eagerly later.
- Evolution within a version is additive only: new optional keys with defaults, never a repurposed key.
- Add a fixture config per version and assert that migrating it validates against the latest schema.

## Adding a component type

1. Add the TypeBox schema and a `REGISTRY` entry.
2. Add cross-reference checks in `lintBlueprint` (which fields it references, what types they must be).
3. Add a renderer under `src/components/renderer/` and a case in `Renderer.tsx`.
4. Mention it in the blueprint system prompt guidance if the LLM should prefer it in some situations.

## The `custom` component: designed views

`custom` lets a model design a view for one person's situation without writing UI code (`src/lib/registry/custom.ts`). The app builder never uses it (`BUILDER_TYPES`); views are designed one at a time by the DESIGN-VIEW prompt flow, from the home page chat or the "Design a view" box on an app's Overview.

- **queries**: named reads of one collection. `value` (one aggregate), `series` (aggregate per group: a field's value, or day/week/month of a date field) or `rows` (up to 24 entries, optional sort). Any query may add a `period` and up to 4 `filters`. They run as parameterised SQL in `customData` (`src/lib/records.ts`), in one tenant transaction, bounded like the built-in components.
- **blocks**: hero (the one big number, with icon, eyebrow, corner verdict and caption), heading, text, stat (optional icon), progress (bar or ring), badge (with an optional condition), icon (a round chip; inside repeat items `cases` pick the icon and tone per row, e.g. by status), bars, chart, divider, and `repeat`, which draws its items once per row of a `rows` query as a grid of cards or a sideways-scrolling `strip` of small tiles.
- **look** (optional): `plain` (white card) or `hero` (filled with a palette's strong tone or black, white text). `alert {when, color, text?}` switches the fill and the hero's verdict while a condition holds. A hero view re-declares the page tokens inside its own box, so every block reads correctly on colour.
- **icons**: a fixed set named by meaning (`VIEW_ICONS`), mapped to Hugeicons in `CustomComponent.tsx`. Text placeholders also take `{today}`.
- **values**: `{number}`, `{query}` (a value query), `{field}` (inside repeat items), or one arithmetic step `{op, a, b}`. Text takes `{query_name}` / `{field_key}` placeholders.

The schema is not recursive on purpose (blocks hold items, items hold nothing). `lintCustom` checks every reference against the collection's real fields; it runs on the model's reply (with one repair) and again in `saveView` whatever the caller sent. Removing a field removes any custom view that reads it (`customFieldKeys`). Removing a view (trash icon on the card, `DELETE /api/components/[id]`) is allowed for `custom` and `code` only.

## The `code` component: bespoke views

`code` is the one type that carries model-written UI code (`src/lib/registry/code.ts`). Data and drawing stay apart: `queries` are the same vocabulary as `custom` and run on the server the same way (RLS, row limits, `customData`); `source` only draws the results it is handed as props and never fetches anything. Chosen with "Bespoke" in the "Design a view" box.

| Piece | Where | What it does |
| --- | --- | --- |
| Design flow | `src/lib/ai/design-code-view.ts`, prompts in `PROMPTS-DESIGN-VIEW/PLAN` and `WRITE-CODE` | plan (queries + design brief, JSON) with `QWEN_MODEL_GENERATE`, then the file with `QWEN_MODEL_CODE`; compile errors go back to the coder, 3 attempts |
| Checks | `compileView` | sucrase TSX -> CommonJS; imports limited to `react`, `motion/react`, `@kit`; obvious escapes (fetch, eval, parent, location, storage, innerHTML) rejected with a readable error. Runs on design, on save and on every render (cached) |
| Sandbox | `src/lib/view-frame.ts` | `iframe sandbox="allow-scripts"` (opaque origin: no cookies, storage or app DOM) and a CSP first in the document: scripts only from `/view-runtime/` and inline, no connect, images, fonts or forms. The CSP, not the lint, is the boundary |
| Runtime | `src/view-runtime/` -> `public/view-runtime/runtime.js` | React, motion and `@kit` (format, Icon, value/series/rows, SVG helpers), bundled by `pnpm view-runtime` before `dev` and `build`; not committed |
| Bridge | `CodeView.tsx` | page -> frame `props`; frame -> page `ready`, `height`, `rendered`, `error`, `layout`. Messages are accepted only from that frame's window |
| Preview gate | `ViewPreview.tsx` | "Add to Overview" waits for `rendered`. An `error` (it threw) or `layout` (content cut off) goes to `POST /api/apps/[slug]/views/design/repair` once automatically, then on request |

Theme: the page's tokens are re-declared on `:root` in the frame (`--bg`, `--ink`, `--accent`, `--c1`...), with the app's palette when it has one, so a bespoke view looks different from the stock cards but still belongs to the app. The frame has no web fonts; it uses the system font stacks.

Removing a field removes any coded view whose queries read it or whose source names it (`codeFieldKeys`).

Not checked automatically: how it looks. A file can draw without errors and still be wrong to the eye (an invalid CSS value is dropped silently). A screenshot critique pass would be the next step.
