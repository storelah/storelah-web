/** table: rows of a collection, paginated. Lives in My data, not on the Overview. */
import { Type, type Static } from "@sinclair/typebox";
import { defineComponent, duplicates, Key, lintKit } from "../module";

/** Most columns a table shows. */
export const TABLE_MAX_COLUMNS = 20;

export const TableV1 = Type.Object(
  {
    collection: Key,
    columns: Type.Array(Key, { minItems: 1, maxItems: 20 }),
    sort: Type.Optional(
      Type.Object(
        { field: Key, direction: Type.Union([Type.Literal("asc"), Type.Literal("desc")]) },
        { additionalProperties: false },
      ),
    ),
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 500 })),
  },
  { additionalProperties: false, description: "A table listing records of a collection." },
);
export type TableConfig = Static<typeof TableV1>;

export const table = defineComponent({
  type: "table",
  schema: TableV1,
  label: "Table",
  onOverview: false,
  guidance: "one per collection: every entry, in the Data tab",
  tile: { size: "l" },
  lint: (cfg, col) => {
    const { errors, need } = lintKit(col);
    cfg.columns.forEach((k) => need(k, "columns"));
    for (const k of new Set(duplicates(cfg.columns))) errors.push(`columns lists ${k} twice`);
    need(cfg.sort?.field, "sort");
    return errors;
  },
  fieldKeys: (cfg) => [...cfg.columns, cfg.sort?.field],
  // A table never goes: it loses the column (or its sort), and with no column left shows the remaining fields.
  onFieldRemoved: (cfg, key, remainingKeys) => {
    const sortsByIt = cfg.sort?.field === key;
    if (!cfg.columns.includes(key) && !sortsByIt) return "keep";
    const columns = cfg.columns.filter((k) => k !== key);
    const { sort, ...rest } = cfg;
    return { update: { ...rest, columns: columns.length ? columns : remainingKeys.slice(0, TABLE_MAX_COLUMNS), ...(sort && !sortsByIt ? { sort } : {}) } };
  },
  // A new column shows up in every table of its collection, while there is room.
  onFieldAdded: (cfg, key) => (cfg.columns.length < TABLE_MAX_COLUMNS && !cfg.columns.includes(key) ? { ...cfg, columns: [...cfg.columns, key] } : null),
});
