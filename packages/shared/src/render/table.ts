/** The "My data" table of a collection, built from its fields (never stored). */
import type { FieldLike } from "../domain/dto";
import type { TableConfig } from "../registry/components";
import { pickDateFieldKey } from "../registry/fields";

/** Just what fullTableConfig reads of a collection, so web rows and API DTOs both fit. */
export type TableCollection = { key: string; fields: Pick<FieldLike, "key" | "type" | "options">[] };

/**
 * The "My data" table of a collection: every field as a column (the registry caps a table at 20),
 * newest first by the collection's date field, 50 rows a page. Not stored; built from the fields.
 */
export function fullTableConfig(col: TableCollection): TableConfig {
  const date = pickDateFieldKey(col.fields);
  return { collection: col.key, columns: col.fields.slice(0, 20).map((f) => f.key), ...(date ? { sort: { field: date, direction: "desc" as const } } : {}), limit: 50 };
}
