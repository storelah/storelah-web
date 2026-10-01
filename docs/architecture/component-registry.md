# Component registry

The registry (`src/lib/registry/components.ts`) is the only vocabulary a mini-app page can use. The LLM never emits code; it emits `{ type, version, title, config }` and `config` must validate against the JSON Schema registered for `(type, version)`.

| Type | Config (v1) | Renders |
| --- | --- | --- |
| `form` | `collection`, optional `fields[]` subset, `submitLabel` | inputs for the collection's fields, posts to `/api/records` |
| `table` | `collection`, `columns[]`, optional `sort {field, direction}`, `limit` | rows of records |
| `chart` | `collection`, `kind` bar/line/pie, `x {field, bucket value/day/week/month}`, `y {aggregate sum/count/avg/min/max, field?}` | ECharts |
| `summary_card` | `collection`, `label`, `aggregate`, `field?`, `period` today/week/month/all | one headline number |
| `calendar` | `collection`, `dateField`, `titleField` | month grid |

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
